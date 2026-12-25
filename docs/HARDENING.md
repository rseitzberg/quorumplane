# Hardening (revisit before the personal project goes into daily use)

Open items, added 2026-12-21 at Robert's request. Revisit both in a hardening phase after the
build is finished and before the personal release is used day to day.

1. **DONE 2026-12-24:** the app is on its own subdomain (Cloudflare Workers, see PERSONAL.md). **Custom domain or subdomain** for the signed-in app (a subdomain of his own domain is likely),
   instead of the GitHub Pages address. Update the Supabase Site URL and redirect list and the
   OAuth authorization path when it changes.
2. **Cloudflare Access** in front of the app, so only he can even load the sign-in page. This needs
   the app on a domain Cloudflare serves; decide together with item 1.

Already in place: the app shows only a sign-in screen when signed out and requests no data; the
personal project returns nothing to logged-out visitors (tested); the public demo is a separate
page with fictional data.
