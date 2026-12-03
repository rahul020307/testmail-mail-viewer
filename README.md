# Testmail Mail Viewer

A private, mobile-friendly viewer for development test emails.

## Stack

- Static frontend: HTML, CSS and vanilla JavaScript
- Hosting: GitHub Pages
- Authentication and session management: Supabase Auth
- Protected mail retrieval: Supabase Edge Function `fetch-emails`
- Mail provider: Testmail GraphQL API (namespace `v66z8`)

## Configure the frontend

1. In Supabase, open **Project Settings → API** (or **Connect**) and copy the project's **publishable key**. The legacy **anon** key is also suitable for browser use.
2. Open `config.js` and replace `PASTE_SUPABASE_PUBLISHABLE_OR_ANON_KEY_HERE` with that public key.
3. The Supabase project URL is already configured in `config.js`.

The publishable/anon key is intended to be used in a browser. Never put a Supabase service-role/secret key, database password, or Testmail API key in frontend files.

## Authentication

The app uses email/password sign-in. Public signups are disabled in Supabase; create/manage accounts from the Supabase dashboard. Only authenticated sessions can invoke `fetch-emails`.

## Deploy with GitHub Pages

1. Push the completed frontend to the repository.
2. In GitHub, open **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, select `main` and `/(root)`, then save.
4. Add the final Pages URL to Supabase **Authentication → URL Configuration → Redirect URLs** if using email-link authentication in future. Email/password sign-in does not require a callback.

## Security notes

- The Testmail API key belongs only in Supabase **Edge Functions → Secrets** as `TESTMAIL_API_KEY`.
- The frontend calls the protected Edge Function and never contacts Testmail directly.
- Email HTML is displayed in a sandboxed iframe after removing active content, forms, remote images and event handlers. Text content is rendered as text, not HTML.
- Do not share inbox screenshots containing OTPs, verification links, personal addresses or message bodies.

## Current status

The login and inbox interface is implemented on the `feature/login-inbox-ui` branch. Before deployment, configure the public Supabase key in `config.js`, verify the Edge Function at runtime, and review GitHub Pages availability for this private repository.
