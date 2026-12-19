# Web / desktop interface

`NEXT_PUBLIC_API_URL` (see `.env.example`) is read **at build time**.
The server's `SE_CORS_ORIGINS` must list the web address and, for the desktop app, `http://tauri.localhost`.
`SE_RESET_URL` is the address of this web app; `#token=...` is appended to it.

Windows edition: the page reads `window.__SE_API_URL__` (set by the Tauri shell to its local server) before `NEXT_PUBLIC_API_URL`. The first start shows the activation form; login uses a user name mapped to `name@local.invalid`.
