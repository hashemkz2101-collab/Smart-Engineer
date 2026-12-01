# Repository map

Verified at commit `6476d73` (2026-11-29), DXF added afterwards (2026-12-01). Re-check with the snapshot script before relying on it.

| Path | Content |
|---|---|
| `apps/web` | Next.js static export (`output: "export"`); account, projects, 2D editor |
| `apps/windows` | Tauri 2 shell that packages the web export |
| `packages/building-model` | TypeScript model schema v3, integer millimetres, geometry |
| `packages/cad-engine` | 2D commands, tools, snap, modify operations |
| `packages/api-client` | Typed API client; `types.gen.ts` is generated |
| `services/backend` | FastAPI modular monolith, SQLAlchemy, Alembic, PostgreSQL |
| `contracts/openapi.json` | Generated API contract |
| `tests/golden` | Shared reference data for TypeScript and Python |
| `tests/e2e` | Playwright browser test |
| `docs/MASTER_ROADMAP_AND_ARCHITECTURE.md` | Roadmap and recorded owner decisions |

Backend modules present: `user_management`, `project_core`, `building_model`, `dxf_exchange`.

## Web and Windows

One UI and one set of packages serve both. Do not fork logic per platform. Anything that needs a
server process, a Node runtime or server rendering breaks the static export.

## Not present

3D view, DXF user interface, DWG/IFC/PDF handling, dimensions, text, automatic design, takeoff, cost, AI gateway
or any AI code, `docs/PRODUCT_SPEC.md`, a `LICENSE` file.
