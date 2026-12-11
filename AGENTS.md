# Diplomacie agent instructions

## Project

- Asynchronous Diplomacy web app with a Django 6, Django REST Framework and SimpleJWT backend on Python 3.13.
- React, React Router, Vite, Axios and i18next on the frontend. Maintain Czech and English together, including API messages and user-facing emails where relevant.
- Development is on Windows with PyCharm. Deployment uses school Kubernetes and PostgreSQL. Do not start a local application database unless the task explicitly calls for it.

## Working in the repository

- Inspect the implementation and relevant tests before changing behavior. Reuse existing code and keep changes focused.
- Reproduce reported defects where possible. Record the map, phase, viewport and zoom for map UI issues. Report static findings separately from reproduced behavior.
- Run relevant tests. PostgreSQL concurrency behavior must be verified on PostgreSQL.
- In the handoff, name the affected files and describe where and what changed.
- Use imports such as `from apps.maps.models import Province` from the backend. The `backend` directory is not a Python package.

## Repository search

- Use the local `diplomacie_index` MCP server when it is available. See [setup and examples](docs/MCP_INDEX.md).
- Start with `find_symbol` for Python and JavaScript/JSX declarations or `search_text` for references. Use `read_source` for relevant lines.
- The index reads the working versions of Git-tracked text files. Check new untracked files and map assets directly, and use `git grep` or `rg` when the index is unavailable.
- When changing source formats or paths the index depends on, update its coverage and run `python -m unittest discover -s tools/mcp_index`.

## Game rules and lifecycle

- The backend supports HOLD, MOVE, SUPPORT HOLD/MOVE, CONVOY, retreats, supply-center ownership and winter adjustments. Known World 901 also supports TRANSFORM.
- Order legality lives in `backend/apps/orders/serializers.py`; adjudication and snapshots live in `backend/apps/orders/services/`. Start with adjudication and convoy tests when changing order resolution.
- Phase transitions, deadline processing, readiness, draws, surrender and game settlement live in `backend/apps/games/services/`. Production disables the creator's manual phase resolver. Preserve automatic resolution and phase-lock semantics.
- Use server state and history snapshots for game outcomes. For token changes, reuse the existing reservation, settlement and ledger services.

## Maps

- Classic Europe uses `frontend/public/maps/standard.svg`. The five additional production variants use `frontend/public/maps/variants/` and share the same `GameMap.jsx` interaction code.
- Start with `backend/apps/maps/definitions/catalog.py`, `backend/apps/maps/variants/` and the variant tests for territory, coast, adjacency and policy data. SVG labels and positions are presentation data.
- Classic SVG aliases include MAO to mid, NAO to nat, NWG to nrg and TYS to tyn. Classic split coasts are SPA nc/sc, STP nc/sc and BUL ec/sc.
- For order UI changes, trace `frontend/src/components/game/GameMap.jsx`, `frontend/src/pages/gameDetail.jsx` and the orders API together. Preserve saved-order visualization and existing map interaction when possible.
