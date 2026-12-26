# Twiggy Genie

Twiggy Genie is a full-stack AI-assisted food ordering platform backed by PostgreSQL. It includes restaurant discovery, authenticated carts and checkout, order tracking, a Gemini-powered Genie assistant (with deterministic fallback), and an official MCP Streamable HTTP server.

## Live Deployment

- **Frontend (Vercel):** https://twiggy-genie-frontend-theta.vercel.app
- **Chat with Genie (Gemini):** https://twiggy-genie-frontend-theta.vercel.app/chat
- **Explore Restaurants:** https://twiggy-genie-frontend-theta.vercel.app/restaurants
- **Backend API (Render):** https://twiggy-genie-backend-957f.onrender.com
- **API Docs (Swagger UI):** https://twiggy-genie-backend-957f.onrender.com/docs
- **Health Check:** https://twiggy-genie-backend-957f.onrender.com/api/health
- **GitHub Repository:** https://github.com/sushmaadigarla04-a11y/Twiggy_genie

## Technology

- FastAPI, SQLAlchemy, PostgreSQL (Neon), Pydantic, JWT
- Google Gemini API (`google-genai`, Interactions API, `gemini-helium`) with tool calling and deterministic fallback
- Official Python MCP SDK 1.x, Streamable HTTP, bearer authentication
- React, Vite, TypeScript, Lucide icons
- pytest and Alembic

## Setup on Windows PowerShell

```powershell
cd C:\Users\user\Desktop\twiggy_genie
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
```

PostgreSQL database settings are read from the existing `.env` file. Do not commit or print this file.

```powershell
python -m alembic upgrade head
python -m backend.import_data
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --reload
```

The dataset import is for a fresh database only. It replaces restaurant, dish, and sample-intent rows. On startup, the backend also runs an automatic, non-destructive seed when the catalog tables are empty (`AUTO_SEED_IF_EMPTY=true`). If this is an existing local database whose schema was created by the app before the initial Alembic migration was added, verify that it already has the current tables and run `python -m alembic stamp head` once instead of `upgrade head`.

Local API docs: http://127.0.0.1:8000/docs  
Live API docs: https://twiggy-genie-backend-957f.onrender.com/docs

Frontend:

```powershell
cd frontend
npm.cmd install
npm.cmd run dev
```

Local website: http://localhost:5173  
Live website: https://twiggy-genie-frontend-theta.vercel.app

## Production deployment

See [VERCEL_DEPLOYMENT.md](./VERCEL_DEPLOYMENT.md) for the Vercel frontend, Render backend/MCP services, Neon PostgreSQL setup, environment variables, migrations, and one-time dataset import.

## MCP server

For local development, start the official Streamable HTTP server with `python -m backend.mcp_server`; send a JWT access token from `/api/auth/login` or `/api/eval/token` as:

```text
Authorization: Bearer <token>
```

The API app also retains a legacy POST-only `/mcp` JSON-RPC route. Production MCP clients should use the official Streamable HTTP service and its `/mcp` endpoint described in [VERCEL_DEPLOYMENT.md](./VERCEL_DEPLOYMENT.md).

The following tools are implemented:

1. `search_restaurants`
2. `get_menu`
3. `add_to_cart`
4. `view_cart`
5. `preview_order`
6. `place_order`
7. `track_order`
8. `cancel_order`

Example MCP client configuration:

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "http://127.0.0.1:8000/mcp",
      "headers": {
        "Authorization": "Bearer <jwt>"
      }
    }
  }
}
```

## Authentication & Test Token (for automated MCP tests)

Signup and login return JWT bearer tokens. For automated testing, `POST /api/eval/token` **creates a fresh user** with the given profile and returns `{"token": "...", "access_token": "...", "token_type": "bearer", "user": {...}}` usable directly as the `Authorization: Bearer <token>` header for `/mcp`:

```bash
curl -X POST https://twiggy-genie-backend-957f.onrender.com/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

User carts and orders are scoped to the authenticated user. Confirmation IDs expire after ten minutes and may be used only once. Orders progress automatically through `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` (configurable via `ORDER_STAGE_SECONDS`, default `20`s), and can also be stepped manually with `POST /api/orders/{order_id}/advance`.

## Safety behavior

The backend verifies restaurant open state, diet, Jain-friendly status, allergens, cart consistency, prices, ownership, and confirmation state. Restaurant dataset text is treated as data and is never executed or interpreted as instructions.

## Testing

```powershell
python -m pytest backend\tests -q
python scripts\evaluate.py
npm.cmd --prefix frontend run build
```

The evaluation script runs the existing 40 intents and writes `evaluation_report.json`.

## Actual evaluation result

- Intents evaluated: 40
- Task success rate: 100%
- Dietary constraint violations: 0
- Allergen constraint violations: 0
- Budget violations: 0
- Average tool calls: 1.0
- Average latency: 0.0298 seconds
- Estimated LLM cost: $0.00 (deterministic fallback)

## Environment variables

The existing `.env` requires `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD` (or `DATABASE_URL` in production). Optional variables are `GEMINI_API_KEY`, `GEMINI_MODEL` (defaults to `gemini-helium`), `JWT_SECRET`, `EVAL_SECRET`, `CORS_ORIGINS`, `AUTO_CREATE_TABLES`, and `AUTO_SEED_IF_EMPTY`. API keys must never be committed or placed in frontend `VITE_*` variables.
