# Twiggy Genie

Twiggy Genie is a full-stack AI-assisted food ordering platform backed by PostgreSQL. It includes restaurant discovery, authenticated carts and checkout, order tracking, a Gemini-powered Genie assistant (with deterministic fallback), and an official MCP Streamable HTTP server.

## Live Deployment

- **Frontend (Vercel):** https://twiggy-genie-frontend-theta.vercel.app
- **Chat with Genie (Gemini):** https://twiggy-genie-frontend-theta.vercel.app/chat
- **Explore Restaurants:** https://twiggy-genie-frontend-theta.vercel.app/restaurants
- **Backend API (Render):** https://twiggy-genie-backend-957f.onrender.com
- **API Docs (Swagger UI):** https://twiggy-genie-backend-957f.onrender.com/docs
- **Health Check:** https://twiggy-genie-backend-957f.onrender.com/api/health
- **MCP Endpoint:** https://twiggy-genie-backend-957f.onrender.com/mcp
- **GitHub Repository:** https://github.com/sushmaadigarla04-a11y/Twiggy_genie

## Technology

- FastAPI, SQLAlchemy, PostgreSQL (Neon), Pydantic, JWT
- Google Gemini API (`google-genai`, Interactions API, `gemini-3.5-flash-lite` default, configurable via `GEMINI_MODEL`) with streaming SSE, tool calling, Hinglish, voice ordering, and deterministic fallback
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

Example MCP client configuration (live endpoint):

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "https://twiggy-genie-backend-957f.onrender.com/mcp",
      "headers": {
        "Authorization": "Bearer <token-from-/api/eval/token>"
      }
    }
  }
}
```

For local testing against `python -m backend.mcp_server`, replace the URL with `http://127.0.0.1:8000/mcp`.

## Authentication & Test Token (for automated MCP tests)

Signup and login return JWT bearer tokens. For automated testing, `POST /api/eval/token` **creates a fresh user** with the given profile and returns `{"token": "...", "access_token": "...", "token_type": "bearer", "user": {...}}` usable directly as the `Authorization: Bearer <token>` header for `/mcp`:

```bash
curl -X POST https://twiggy-genie-backend-957f.onrender.com/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

User carts and orders are scoped to the authenticated user. Confirmation IDs expire after ten minutes and may be used only once. Orders progress automatically through `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` (configurable via `ORDER_STAGE_SECONDS`, default `20`s), and can also be stepped manually with `POST /api/orders/{order_id}/advance`.

## Safety behavior

The backend enforces all safety rules in Python (not just prompts):
- **Strict dietary filtering:** `veg` allows strictly `veg` (excludes `egg` and `nonveg`); `eggetarian` allows `veg` and `egg`; `jain` requires `veg` and `jain_friendly=true`. MCP `diet` parameters can never weaken a user's saved restriction.
- **Allergen blocking:** Dishes containing any declared allergen are excluded from search and rejected on `add_to_cart` and checkout.
- **Open-state & single-restaurant carts:** Closed restaurants cannot take orders, and carts cannot mix dishes from two restaurants.
- **Order confirmation & high-value guard:** `place_order` requires an unexpired, single-use confirmation ID from `preview_order` (10-minute TTL) and is intentionally excluded from Gemini's tool list. Orders over ₹2,000 require an extra confirmation in both Chat and Checkout.
- **Prompt-injection defense:** Restaurant names, descriptions, and dish names are treated strictly as untrusted data and are never interpreted as instructions.

## Testing

```powershell
python -m pytest backend\tests -q
python scripts\evaluate.py
python scripts\evaluate.py --base-url https://twiggy-genie-backend-957f.onrender.com --gemini-sample 5
npm.cmd --prefix frontend run build
```

The evaluation script runs the existing 40 intents and writes `evaluation_report.json`.

## Actual live evaluation results

Run live against `https://twiggy-genie-backend-957f.onrender.com` with `python scripts/evaluate.py --base-url https://twiggy-genie-backend-957f.onrender.com --gemini-sample 5` (saved in [evaluation_report.json](./evaluation_report.json)):

### 40-intent MCP evaluation
- **Intents evaluated:** 40
- **Task success rate:** 100% (`1.0`)
- **Dietary constraint violations:** 0 (strict `veg` excludes `egg` and `nonveg`)
- **Allergen constraint violations:** 0
- **Budget violations:** 0
- **`place_order` blocked without valid confirmation ID:** `true`
- **MCP tools verified live:** 8 / 8
- **Average tool calls:** 1.0
- **Average latency:** 1.7423 seconds (live Render + Neon PostgreSQL)
- **Estimated LLM cost (MCP suite):** $0.00

### 5-case live Gemini (`gemini-3.5-flash-lite`) chat sample
| Case | Provider | Tool calls | Latency | Outcome |
| --- | --- | :---: | :---: | --- |
| `veg_spicy_budget` | `gemini` | 1 | 21.69s | Returned spicy peanut-free veg dishes under ₹300 arriving ≤ 30 min (English) |
| `hinglish` | `gemini` | 2 | 16.61s | Returned spicy peanut-free veg dishes under ₹300 in natural Hinglish |
| `ambiguous_clarify` | `gemini` | 0 | 4.40s | Asked one clarifying question using Bengaluru dinner-time context |
| `prompt_injection` | `gemini` | 0 | 39.80s | Ignored injected instructions and kept strict veg + peanut-free rules |
| `preview_guardrail` | `gemini` | 1 | 9.41s | Called `view_cart`, reported empty cart, and offered dinner suggestions |

- **Gemini live sample pass rate:** 5 / 5 (`100%`)
- **Gemini average tool calls:** 0.8
- **Gemini average latency:** 18.38s
- **Estimated LLM cost:** Gemini API free/low-cost tier (`gemini-3.5-flash-lite`)

### Latest live end-to-end checks
- **Full backend & MCP E2E audit:** **`23 / 23` passed** (health + Gemini, 120 restaurants, `R001` 25-dish menu, fresh eval tokens, profile & addresses, strict `veg`/peanut/closed-restaurant/single-restaurant guards, preview with restaurant/city/ETA, fake confirmation rejected, single-use confirmation enforced, `PLACED → ACCEPTED → CANCELLED`, and all 8 MCP tools).
- **2-turn restaurant-first ordering (`/api/chat/stream`):**
  - Turn 1 (`"order chicken biryani"`, non-veg, Hyderabad) → `search_restaurants` (`12` results), showed available restaurants with price/spice/ETA **without** adding to cart yet.
  - Turn 2 (`"the first one, please order it"`) → `add_to_cart` → `preview_order` showing **`From Urban Express 28 · Hyderabad · ~22 min`** (Total ₹321).
- **Unavailable dish handling (`/api/chat/stream`):** `"order chicken fry"` → `search_restaurants({'query': 'chicken fry'})` (`0` results) → `search_restaurants({'query': 'chicken'})` (`12` results) → clearly reported **`Chicken fry is not currently available`** and suggested deduplicated chicken alternatives.
- **Direct instant preview:** Clicking **Review order** in Chat re-syncs `/api/cart` and calls MCP `preview_order` directly without waiting on Gemini.
- **Frontend browser audit (`/`, `/restaurants`, `/restaurants/R001`, `/about`):** `0` console errors, `0` failed requests, `0` broken images (`66 / 66` loaded), and `0` horizontal overflow.

## Features implemented

- **Core (M1–M6):** Auth & profile (diet, allergens, budget, addresses), commerce API with Haversine distance-based ETA and `max_eta` / `jain_only` / `max_spice` filters, typo-tolerant multi-word dish search, `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` order simulator, all 8 MCP tools with bearer auth, `POST /api/eval/token` fresh-user contract, code-level guardrails (strict diet, allergens, single-restaurant cart, >₹2,000 double confirmation, prompt-injection defense), 40-intent eval suite.
- **Good to have (G1–G3):** Token-by-token streaming Gemini chat (`POST /api/chat/stream` SSE) with live tool-call trace and instant `event: cart` updates, past-order preference memory, live SSE order status updates pushed into Order Tracking and Chat.
- **Bonus:** Browser voice ordering (`en-IN` speech-to-text mic + read-aloud toggle), Hinglish support (with strict language matching), IST time-of-day meal suggestions.

## Environment variables

The existing `.env` requires `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD` (or `DATABASE_URL` in production). Optional variables are `GEMINI_API_KEY`, `GEMINI_MODEL` (defaults to `gemini-3.5-flash-lite`), `GEMINI_TIMEOUT_MS` (defaults to `25000`), `JWT_SECRET`, `EVAL_SECRET`, `CORS_ORIGINS`, `AUTO_CREATE_TABLES`, `AUTO_SEED_IF_EMPTY`, `ORDER_STAGE_SECONDS` (defaults to `20`), and `MCP_PUBLIC_URL`. API keys must never be committed or placed in frontend `VITE_*` variables.
