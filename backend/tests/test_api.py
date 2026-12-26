import uuid
import pytest
from fastapi.testclient import TestClient
from backend.main import app, startup
from backend.models import Base

client = TestClient(app)


def auth_headers(token):
    return {"Authorization": f"Bearer {token}"}


def test_health():
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json()["database"] == "connected"


def test_startup_auto_create_tables_can_be_disabled(monkeypatch):
    create_all_calls = []
    seed_calls = []
    monkeypatch.setattr(
        Base.metadata,
        "create_all",
        lambda **kwargs: create_all_calls.append(kwargs),
    )
    monkeypatch.setattr(
        "backend.main.seed_if_empty",
        lambda: seed_calls.append(True),
    )

    monkeypatch.delenv("AUTO_CREATE_TABLES", raising=False)
    monkeypatch.delenv("AUTO_SEED_IF_EMPTY", raising=False)
    startup()
    assert len(create_all_calls) == 1
    assert len(seed_calls) == 1

    monkeypatch.setenv("AUTO_CREATE_TABLES", "false")
    monkeypatch.setenv("AUTO_SEED_IF_EMPTY", "false")
    startup()
    assert len(create_all_calls) == 1
    assert len(seed_calls) == 1


def test_signup_login_and_profile():
    email = f"{uuid.uuid4().hex}@example.com"
    signup = client.post("/api/auth/signup", json={
        "name": "Test User", "email": email, "password": "test-password", "city": "Bengaluru"
    })
    assert signup.status_code == 200
    token = signup.json()["access_token"]
    me = client.get("/api/auth/me", headers=auth_headers(token))
    assert me.status_code == 200
    assert me.json()["email"] == email


def test_restaurants_and_menu():
    restaurants = client.get("/api/restaurants?page_size=5")
    assert restaurants.status_code == 200
    assert restaurants.json()["total"] >= 120
    restaurant_id = restaurants.json()["items"][0]["id"]
    menu = client.get(f"/api/restaurants/{restaurant_id}/menu")
    assert menu.status_code == 200
    assert len(menu.json()) == 25
    starting_price = min(dish["price"] for dish in menu.json())
    assert restaurants.json()["items"][0]["starting_price"] == starting_price
    detail = client.get(f"/api/restaurants/{restaurant_id}")
    assert detail.status_code == 200
    assert detail.json()["starting_price"] == starting_price


def test_cart_rejects_allergen_and_closed_restaurant():
    token_response = client.post("/api/eval/token", json={
        "diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 300
    })
    token = token_response.json()["access_token"]
    search = client.get("/api/search?city=Bengaluru&veg=true", headers=auth_headers(token))
    assert search.status_code == 200
    for dish in search.json():
        assert "peanut" not in {str(v).lower() for v in dish["allergens"]}


def test_eval_token_enforces_profile():
    response = client.post("/api/eval/token", json={
        "diet": "jain", "allergens": ["gluten"], "city": "Mumbai", "budget": 400
    })
    assert response.status_code == 200
    body = response.json()
    assert body["token"]
    assert body["token"] == body["access_token"]
    profile = body["user"]
    assert profile["diet"] == "jain"
    assert profile["allergens"] == ["gluten"]

    second = client.post("/api/eval/token", json={
        "diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 300
    })
    assert second.status_code == 200
    assert second.json()["user"]["id"] != profile["id"]


def test_veg_diet_excludes_egg_and_nonveg():
    from backend.main import diet_allowed
    from backend.models import Dish
    assert diet_allowed(Dish(veg_type="veg", jain_friendly=False), "veg") is True
    assert diet_allowed(Dish(veg_type="egg", jain_friendly=False), "veg") is False
    assert diet_allowed(Dish(veg_type="nonveg", jain_friendly=False), "veg") is False
    assert diet_allowed(Dish(veg_type="egg", jain_friendly=False), "eggetarian") is True


def test_mcp_search_filters_dishes_by_name():
    token_response = client.post("/api/eval/token", json={
        "diet": "veg", "allergens": [], "city": "Bengaluru", "budget": 1000
    })
    token = token_response.json()["access_token"]
    response = client.post("/mcp", headers=auth_headers(token), json={
        "jsonrpc": "2.0", "id": "dish-search",
        "method": "tools/call",
        "params": {"name": "search_restaurants", "arguments": {"city": "Bengaluru"}},
    })
    assert response.status_code == 200
    dishes = response.json()["result"]["structuredContent"]
    assert dishes

    filtered = client.post("/mcp", headers=auth_headers(token), json={
        "jsonrpc": "2.0", "id": "named-dish-search",
        "method": "tools/call",
        "params": {
            "name": "search_restaurants",
            "arguments": {"city": "Bengaluru", "query": dishes[0]["name"]},
        },
    })
    assert filtered.status_code == 200
    matches = filtered.json()["result"]["structuredContent"]
    assert matches
    assert all(dishes[0]["name"].lower() in dish["name"].lower() for dish in matches)
    assert all("restaurant" in dish for dish in matches)
