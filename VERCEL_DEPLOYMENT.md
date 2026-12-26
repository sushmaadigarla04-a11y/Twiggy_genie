# Vercel deployment guide

This setup uses Vercel for the React/Vite SPA, Render for the FastAPI and MCP services, and Neon PostgreSQL.

## Current live deployment

| Service | URL |
| --- | --- |
| Frontend (Vercel) | https://twiggy-genie-frontend-theta.vercel.app |
| Chat with Genie | https://twiggy-genie-frontend-theta.vercel.app/chat |
| Explore Restaurants | https://twiggy-genie-frontend-theta.vercel.app/restaurants |
| Backend API (Render) | https://twiggy-genie-backend-957f.onrender.com |
| API Docs (Swagger UI) | https://twiggy-genie-backend-957f.onrender.com/docs |
| Health Check | https://twiggy-genie-backend-957f.onrender.com/api/health |
| GitHub Repository | https://github.com/sushmaadigarla04-a11y/Twiggy_genie |

## Why this architecture

- Vercel is a good fit for the static Vite frontend and its SPA route rewrite.
- Vercel's Python Functions can run ASGI applications and stream responses, but they are request-scoped and subject to function duration limits. Twiggy Genie has order-status SSE and an MCP Streamable HTTP server. Render keeps those backend services on a long-running process rather than relying on function lifetime limits.
- The official MCP server is `backend.mcp_server:mcp_app`; it uses the Python MCP SDK's Streamable HTTP transport and is configured statelessly. The separate `backend.main` app also has a legacy POST-only `/mcp` JSON-RPC route. Use the official service's `/mcp` endpoint for MCP clients.
- Neon is the production PostgreSQL database. The existing backend accepts `DATABASE_URL` and normalizes PostgreSQL URLs for psycopg.

## 1. Prepare the repository

Push the project to a Git provider that both Vercel and Render can access. Do not commit `.env`, `.env.*`, API keys, or production database URLs. The root `.gitignore` and `frontend/.vercelignore` exclude environment files, dependencies, and generated output. If a secret was committed previously, remove it from repository history and rotate it; adding it to `.gitignore` does not remove an already tracked file.

## 2. Create Neon PostgreSQL

1. Create a Neon project and database.
2. Copy the pooled connection string from Neon (the hostname normally contains `-pooler`). It should be a PostgreSQL URL with TLS, typically including `sslmode=require`.
3. Store this URL only in Render's environment settings as `DATABASE_URL`. Do not put it in frontend variables or source control.

For a fresh Neon database, run these commands once from the repository root in a Render Shell or one-off job that has the Render environment configured:

```sh
python -m alembic upgrade head
python backend/import_data.py
```

The Alembic initial revision creates the application tables. The importer calls `create_all` and then replaces the restaurant, dish, and sample-intent rows from `data/raw/1797832421911-twiggy_genie_v1/twiggy_genie_v1/`. Run it only once on a fresh database; do not add it to the build, start, or per-deploy command because it deletes and reloads those rows.

If you must initialize from a local PowerShell session instead, set `DATABASE_URL` temporarily in that shell and run the same commands using `python backend\import_data.py`. Clear the variable afterward with `Remove-Item Env:DATABASE_URL`. Do not save the production URL to a committed file.

For a local database whose tables were already created by the app before this initial migration existed, verify the schema matches the current models, then run `python -m alembic stamp head` instead of `upgrade head`. Do not stamp a new or incomplete database.

## 3. Deploy the API on Render

Create a Render **Web Service** from the repository:

| Setting | Value |
| --- | --- |
| Root Directory | Repository root (`.`) |
| Runtime | Python |
| Build Command | `pip install -r requirements.txt` |
| Start Command | `uvicorn backend.main:app --host 0.0.0.0 --port $PORT` |

Configure these environment variables in Render's private environment settings:

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | Neon pooled PostgreSQL URL with TLS |
| `JWT_SECRET` | Long, random, unique production signing secret |
| `EVAL_SECRET` | Long, random, unique secret if the evaluation-token endpoint is used |
| `CORS_ORIGINS` | Comma-separated exact browser origins, e.g. `https://twiggy-genie-frontend-theta.vercel.app` |
| `AUTO_CREATE_TABLES` | `false`; production schema is managed by Alembic |
| `AUTO_SEED_IF_EMPTY` | `true` (default) to populate an empty catalog once without deleting existing rows, or `false` to disable |
| `GEMINI_API_KEY` | Google AI Studio API key to enable Gemini chat on `/api/chat` (private backend env only) |
| `GEMINI_MODEL` | Optional model override (defaults to `gemini-3.5-flash-lite`) |

Never use `*` for `CORS_ORIGINS` while credentials are enabled. Add each Vercel preview origin explicitly if previews need API access.

Run `python -m alembic upgrade head` as the Render pre-deploy migration command, before the API starts serving a fresh database. If your Render plan does not provide a pre-deploy command, run it from the service shell before relying on the API. Repeat it as the release/pre-deploy step for later schema changes. `AUTO_CREATE_TABLES=false` prevents application startup from implicitly creating production tables.

## 4. Deploy the official MCP service on Render

Create a second Render **Web Service** from the same repository. Use the same root directory and build command as the API service:

| Setting | Value |
| --- | --- |
| Root Directory | Repository root (`.`) |
| Runtime | Python |
| Build Command | `pip install -r requirements.txt` |
| Start Command | `uvicorn backend.mcp_server:mcp_app --host 0.0.0.0 --port $PORT` |

Set `DATABASE_URL` and `JWT_SECRET` to the same values as the API service. Set `MCP_PUBLIC_URL` to the origin assigned to this MCP service, without a trailing slash or `/mcp`, for example `https://<your-mcp-service>.onrender.com`. The server uses it to publish its OAuth issuer/resource metadata; local development falls back to `http://127.0.0.1:8000`.

The public MCP endpoint is then `https://<your-mcp-service>.onrender.com/mcp`. The MCP server defines all eight existing tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, and `cancel_order`.

If you choose Railway instead, create equivalent API and MCP services from the repository, use the same commands and environment variables, and set `MCP_PUBLIC_URL` to the MCP service's public origin.

## 5. Deploy the frontend on Vercel

Import the repository into Vercel and set:

| Setting | Value |
| --- | --- |
| Framework Preset | Vite |
| Root Directory | `frontend` |
| Install Command | `npm ci` |
| Build Command | `npm run build` |
| Output Directory | `dist` |

Add this environment variable to the Vercel **Production** environment (and Preview too, if previews should call the backend):

| Variable | Value |
| --- | --- |
| `VITE_API_BASE_URL` | The API service origin, e.g. `https://twiggy-genie-backend-957f.onrender.com` |

Use the origin only, without a trailing slash or API path. `VITE_API_BASE_URL` is compiled into the public frontend bundle; it must never contain a secret. The frontend retains `http://127.0.0.1:8000` as its local fallback, and the previous `VITE_API_URL` name remains a compatibility fallback.

`frontend/vercel.json` rewrites SPA paths to `/index.html`, allowing React Router deep links to load.

## Gemini API status

Gemini is integrated in `backend/gemini_agent.py` using the official `google-genai` SDK and the Interactions API (`gemini-3.5-flash-lite` by default, configurable via `GEMINI_MODEL`). Store `GEMINI_API_KEY` only in Render's private backend environment settings — never in Vercel or any `VITE_*` variable. If `GEMINI_API_KEY` is unset or an API call fails, `/api/chat` falls back cleanly to deterministic logic. Check `https://twiggy-genie-backend-957f.onrender.com/api/health` to confirm `"ai": {"enabled": true, "provider": "gemini"}`.

## Local development and verification

Local frontend development still defaults to `http://127.0.0.1:8000`. Keep local database credentials in the ignored root `.env`. Run the existing checks from the repository root:

```powershell
python -m alembic upgrade head
python -m pytest backend\tests -q
npm.cmd --prefix frontend run build
```

To check that secrets remain ignored before pushing, run `git check-ignore -v .env` and `git status --short`. This guide prepares configuration only; deployment must still be performed from accounts you control.
