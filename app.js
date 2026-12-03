(() => {
  "use strict";
  if (window.__APP_DIAG__) window.__APP_DIAG__.appStarted = true;
  const config = window.APP_CONFIG || {};
  const authView = document.getElementById("authView");
  const mailView = document.getElementById("mailView");
  const loginForm = document.getElementById("loginForm");
  const loginButton = document.getElementById("loginButton");
  const authMessage = document.getElementById("authMessage");
  const emailList = document.getElementById("emailList");
  const inboxStatus = document.getElementById("inboxStatus");
  const readerContent = document.getElementById("readerContent");
  const emptyReader = document.getElementById("emptyReader");
  const state = { supabase: null, emails: [], selectedTag: null };
  const installButton = document.getElementById("installButton");
  let deferredInstallPrompt = null;

  // Register the app shell for installation and reliable repeat loading.
  // The service worker only caches same-origin static files, never Supabase data.
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./service-worker.js", { scope: "./" })
      .catch(error => console.warn("App installation support unavailable:", error));
  }

  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    deferredInstallPrompt = event;
    if (installButton) installButton.hidden = false;
  });

  if (installButton) {
    installButton.addEventListener("click", async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      installButton.hidden = true;
    });
  }

  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    if (installButton) installButton.hidden = true;
  });

  function showMessage(message, success = false) {
    authMessage.textContent = message || "";
    authMessage.className = success ? "message success" : "message";
  }
  function configReady() {
    return config.SUPABASE_URL && config.SUPABASE_ANON_KEY &&
      !config.SUPABASE_ANON_KEY.includes("PASTE_");
  }
  function showAuth() {
    authView.classList.remove("hidden");
    mailView.classList.add("hidden");
  }
  function showMail() {
    authView.classList.add("hidden");
    mailView.classList.remove("hidden");
    loadInbox();
  }
  function formatDate(value) {
    if (value === null || value === undefined || value === "") return "";
    let date = typeof value === "number" ? new Date(value < 1e12 ? value * 1000 : value) : new Date(value);
    if (Number.isNaN(date.getTime()) && typeof value === "number") date = new Date(value < 1e12 ? value * 1000 : value);
    return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat(undefined, { dateStyle:"medium", timeStyle:"short" }).format(date);
  }
  function senderName(message) {
    return message.from_parsed?.name || message.from_parsed?.address || message.from || "Unknown sender";
  }
  function senderAddress(message) {
    return message.from_parsed?.address || message.from || "";
  }
  function preview(message) {
    const text = (message.text || "").replace(/\s+/g, " ").trim();
    return text || "Open message to view its content";
  }
  function renderList() {
    const query = document.getElementById("searchInput").value.trim().toLowerCase();
    const filtered = state.emails.filter(m =>
      [m.subject, m.from, m.from_parsed?.name, m.from_parsed?.address, m.text, m.tag]
        .filter(Boolean).join(" ").toLowerCase().includes(query));
    document.getElementById("emailCount").textContent = String(state.emails.length);
    emailList.replaceChildren();
    if (!filtered.length) {
      inboxStatus.textContent = state.emails.length ? "No matching messages." : "No messages found in this inbox yet.";
      return;
    }
    inboxStatus.textContent = "";
    filtered.forEach(message => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "email-item" + (state.selectedTag === message.tag ? " selected" : "");
      const meta = document.createElement("div"); meta.className = "email-meta";
      const sender = document.createElement("span"); sender.className = "email-sender"; sender.textContent = senderName(message);
      const date = document.createElement("span"); date.textContent = formatDate(message.timestamp);
      meta.append(sender, date);
      const subject = document.createElement("div"); subject.className = "email-subject"; subject.textContent = message.subject || "(no subject)";
      const snippet = document.createElement("div"); snippet.className = "email-preview"; snippet.textContent = preview(message);
      button.append(meta, subject, snippet);
      button.addEventListener("click", () => openMessage(message));
      emailList.append(button);
    });
  }
  function safeLinkUrl(value) {
    const raw = String(value || "").trim();
    if (!raw || /[\u0000-\u001f\u007f]/.test(raw)) return null;
    try {
      const url = new URL(raw);
      if (!["http:", "https:", "mailto:"].includes(url.protocol)) return null;
      if ((url.protocol === "http:" || url.protocol === "https:") && (url.username || url.password)) return null;
      return url.href;
    } catch (_) {
      return null;
    }
  }
  function appendLinkedText(container, value) {
    const text = String(value || "");
    const urlPattern = /https?:\/\/[^\s<>"']+/gi;
    let cursor = 0;
    let match;
    while ((match = urlPattern.exec(text)) !== null) {
      let candidate = match[0];
      const trailing = candidate.match(/[.,!?;:)}\]]+$/)?.[0] || "";
      if (trailing) candidate = candidate.slice(0, -trailing.length);
      const safeUrl = safeLinkUrl(candidate);
      if (!safeUrl) continue;
      container.append(document.createTextNode(text.slice(cursor, match.index)));
      const link = document.createElement("a");
      link.href = safeUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = candidate;
      container.append(link, document.createTextNode(trailing));
      cursor = match.index + match[0].length;
    }
    container.append(document.createTextNode(text.slice(cursor)));
  }
  function safeEmailHtml(html) {
    const parsed = new DOMParser().parseFromString(String(html || ""), "text/html");
    const blocked = new Set(["SCRIPT","STYLE","LINK","META","BASE","IFRAME","FRAME","FRAMESET","OBJECT","EMBED","FORM","INPUT","BUTTON","TEXTAREA","SELECT","VIDEO","AUDIO","SOURCE","SVG","MATH","PICTURE","TRACK","CANVAS","TEMPLATE","NOSCRIPT"]);
    parsed.querySelectorAll("*").forEach(node => {
      if (blocked.has(node.tagName)) { node.remove(); return; }
      [...node.attributes].forEach(attr => {
        const name = attr.name.toLowerCase();
        if (name.startsWith("on") || ["srcdoc","style","srcset","poster","background","formaction","action"].includes(name)) node.removeAttribute(attr.name);
        if (["href","src","xlink:href","action","formaction"].includes(name)) {
          const value = (attr.value || "").trim();
          if (name !== "href" || !safeLinkUrl(value)) node.removeAttribute(attr.name);
          else node.setAttribute("href", safeLinkUrl(value));
        }
      });
      if (node.tagName === "IMG") node.remove();
      if (node.tagName === "A") {
        if (!safeLinkUrl(node.getAttribute("href"))) {
          node.replaceWith(document.createTextNode(node.textContent || ""));
          return;
        }
        node.setAttribute("target","_blank");
        node.setAttribute("rel","noopener noreferrer");
      }
    });
    const walker = parsed.createTreeWalker(parsed.body, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.parentElement?.closest("a,script,style,code,pre")) continue;
      if (/https?:\/\//i.test(node.nodeValue || "")) textNodes.push(node);
    }
    textNodes.forEach(node => {
      const fragment = document.createDocumentFragment();
      appendLinkedText(fragment, node.nodeValue || "");
      node.replaceWith(fragment);
    });
    return parsed.body.innerHTML;
  }
  function openMessage(message) {
    state.selectedTag = message.tag;
    renderList();
    emptyReader.classList.add("hidden");
    readerContent.classList.remove("hidden");
    document.getElementById("readerSubject").textContent = message.subject || "(no subject)";
    document.getElementById("readerFrom").textContent = senderAddress(message) || senderName(message);
    document.getElementById("senderAvatar").textContent = (senderName(message).trim()[0] || "?").toUpperCase();
    document.getElementById("readerTag").textContent = message.tag ? "Message tag: " + message.tag : "";
    document.getElementById("readerDate").textContent = formatDate(message.timestamp);
    const body = document.getElementById("readerBody");
    body.replaceChildren();
    if (message.html) {
      const note = document.createElement("p"); note.className = "html-note"; note.textContent = "HTML preview — scripts, forms, remote images and active content are disabled.";
      const frame = document.createElement("iframe");
      frame.setAttribute("sandbox", "allow-popups allow-popups-to-escape-sandbox");
      frame.setAttribute("title", "Sanitized email HTML preview");
      const safe = safeEmailHtml(message.html);
      frame.srcdoc = "<!doctype html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><style>body{font:14px/1.6 Arial,sans-serif;color:#202124;margin:16px;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%;border-collapse:collapse}a{color:#1769aa}</style></head><body>" + safe + "</body></html>";
      body.append(note, frame);
    } else {
      const pre = document.createElement("pre");
      appendLinkedText(pre, message.text || "This message has no text or HTML body.");
      body.append(pre);
    }
  }
  async function loadInbox() {
    inboxStatus.textContent = "Loading your messages…";
    document.getElementById("refreshButton").disabled = true;
    try {
      const { data, error } = await state.supabase.functions.invoke("fetch-emails", { method: "POST", body: {} });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      state.emails = Array.isArray(data?.emails) ? data.emails : [];
      state.selectedTag = null;
      emptyReader.classList.remove("hidden"); readerContent.classList.add("hidden");
      renderList();
    } catch (error) {
      console.error("Inbox request failed:", error);
      inboxStatus.textContent = "Could not load inbox. " + (error.message || "Please try again.");
    } finally {
      document.getElementById("refreshButton").disabled = false;
    }
  }
  async function init() {
    if (!window.supabase?.createClient) {
      showMessage("The Supabase client could not load. Check your internet connection and refresh.");
      return;
    }
    if (!configReady()) {
      showMessage("Setup needed: add your Supabase publishable/anon key to config.js. See README for instructions.");
      loginButton.disabled = true;
      return;
    }
    if (window.__APP_DIAG__) {
      window.__APP_DIAG__.supabaseSdkLoaded = true;
      window.__APP_DIAG__.configLoaded = true;
    }
    state.supabase = window.supabase.createClient(config.SUPABASE_URL, config.SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
    const { data: { session } } = await state.supabase.auth.getSession();
    if (session) showMail(); else showAuth();
    state.supabase.auth.onAuthStateChange((_event, sessionNow) => {
      if (sessionNow) showMail(); else showAuth();
    });
  }
  loginForm.addEventListener("submit", async event => {
    event.preventDefault();
    showMessage("");
    loginButton.disabled = true; loginButton.textContent = "Signing in…";
    try {
      const email = document.getElementById("email").value.trim();
      const password = document.getElementById("password").value;
      if (!state.supabase) throw new Error("Authentication has not initialized. Refresh the page and try again.");
      const { data, error } = await state.supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      const session = data?.session || (await state.supabase.auth.getSession()).data?.session;
      if (!session) throw new Error("Supabase returned no login session. Please share this diagnostic message.");
      showMessage("Signed in successfully.", true);
    } catch (error) {
      showMessage(error.message || "Sign-in failed. Check your details and try again.");
    } finally {
      loginButton.disabled = false; loginButton.innerHTML = 'Sign in <span>→</span>';
    }
  });
  if (window.__APP_DIAG__) window.__APP_DIAG__.submitHandlerReady = true;
  document.getElementById("refreshButton").addEventListener("click", loadInbox);
  document.getElementById("searchInput").addEventListener("input", renderList);
  document.getElementById("signOutButton").addEventListener("click", async () => {
    await state.supabase.auth.signOut();
    state.emails = [];
  });
  document.getElementById("backButton").addEventListener("click", () => {
    emptyReader.classList.remove("hidden"); readerContent.classList.add("hidden"); state.selectedTag = null; renderList();
  });
  init().catch(error => {
    console.error("Application startup failed:", error);
    showMessage("Startup error: " + (error?.message || "Unknown error") + " — please share this message.");
    if (window.__APP_DIAG__) window.__APP_DIAG__.startupError = true;
  });
})();
