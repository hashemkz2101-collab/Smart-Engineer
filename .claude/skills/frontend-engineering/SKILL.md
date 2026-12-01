---
name: frontend-engineering
description: "Web and Windows UI: Next.js, React, TypeScript, state, API use, dashboards, file screens, design-tool UI, responsive and accessibility. Use for any user interface change."
---

# Frontend engineering

`repo:apps/web` is a Next.js static export, also packaged by Tauri in `repo:apps/windows`. React
and TypeScript; shared logic lives in `repo:packages`.

## Rules

- No server rendering, API routes or server-only Next.js features: they break the export.
- Geometry and editing rules belong in `cad-engine` or `building-model`, not in components.
- Call the server through `@smart-engineer/api-client`; add missing calls there with tests.
- `NEXT_PUBLIC_API_URL` is fixed at build time and must never hold a secret.
- UI text is Persian and right-to-left; numbers, coordinates and code stay left-to-right.
- Never lose user work silently: show unsaved state and handle save conflicts.
- Do not show a control for a feature that does not work.

## Procedure

1. Read the component and the engine functions it calls.
2. Change logic in packages first, with tests; then the UI.
3. `npm test` and `npm run build:web` at the root.
4. For visible behaviour, extend `repo:tests/e2e/test_web.py` and check the screen.

State, performance and accessibility: [frontend conventions](references/frontend-conventions.md).
