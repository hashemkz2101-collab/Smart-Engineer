# Web / desktop interface

`NEXT_PUBLIC_API_URL` (see `.env.example`) is read **at build time**.
The server's `SE_CORS_ORIGINS` must list the web address and, for the desktop app, `http://tauri.localhost`.
`SE_RESET_URL` is the address of this web app; `#token=...` is appended to it.
