import logging
import os
import math
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional, List
from fastapi import FastAPI, Depends, HTTPException, Header, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import or_, func
from sqlalchemy.orm import Session
from jose import jwt, JWTError
from passlib.hash import pbkdf2_sha256

from backend.database import engine, SessionLocal
from backend.gemini_agent import (
    current_meal_context, gemini_status, is_gemini_configured,
    run_gemini_chat, stream_gemini_chat,
)
from backend.import_data import seed_if_empty
from backend.models import (
    Base, User, Address, Restaurant, Dish, Cart, CartItem, Order, OrderItem,
    OrderEvent, Confirmation, Conversation
)
from starlette.applications import Starlette
from starlette.routing import Mount

JWT_SECRET = os.getenv("JWT_SECRET", "development-only-change-me")
JWT_ALGORITHM = "HS256"
EVAL_SECRET = os.getenv("EVAL_SECRET", "twiggy-eval-development")

app = FastAPI(title="Twiggy Genie API", version="1.0.0")
cors_origins = [
    origin.strip()
    for origin in os.getenv(
        "CORS_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173"
    ).split(",")
    if origin.strip()
]
app.add_middleware(
    CORSMiddleware, allow_origins=cors_origins, allow_credentials=True,
    allow_methods=["*"], allow_headers=["*"]
)


class SignupIn(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    city: str = "Bengaluru"


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class EvalProfileIn(BaseModel):
    diet: str = "veg"
    allergens: List[str] = []
    city: str = "Bengaluru"
    budget: Optional[float] = None


class ProfileIn(BaseModel):
    name: Optional[str] = None
    city: Optional[str] = None
    diet: Optional[str] = None
    allergens: Optional[List[str]] = None
    budget: Optional[float] = None


class AddressIn(BaseModel):
    label: str = "Home"
    line1: str = Field(min_length=3)
    city: str
    postal_code: Optional[str] = None
    lat: Optional[float] = None
    lng: Optional[float] = None
    is_default: bool = False


class CartItemIn(BaseModel):
    dish_id: str
    quantity: int = Field(default=1, ge=1, le=20)


class CartQuantityIn(BaseModel):
    quantity: int = Field(ge=1, le=20)


class ChatIn(BaseModel):
    message: str = Field(min_length=1, max_length=2000)
    previous_interaction_id: Optional[str] = None


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def create_token(user_id: str, profile: dict | None = None):
    payload = {
        "sub": user_id,
        "profile": profile or {},
        "exp": datetime.now(timezone.utc) + timedelta(days=7),
        "iat": datetime.now(timezone.utc),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def current_user(authorization: str = Header(...), db: Session = Depends(get_db)):
    if not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "Bearer authentication required")
    token = authorization.split(" ", 1)[1]
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        user_id = payload["sub"]
    except (JWTError, KeyError):
        raise HTTPException(401, "Invalid or expired token")
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(401, "User not found")
    return user


def get_cart(db: Session, user: User):
    cart = db.query(Cart).filter(Cart.user_id == user.id).first()
    if not cart:
        cart = Cart(id=str(uuid.uuid4()), user_id=user.id)
        db.add(cart)
        db.commit()
        db.refresh(cart)
    return cart


ORDER_LIFECYCLE = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]
ORDER_STAGE_SECONDS = max(5, int(os.getenv("ORDER_STAGE_SECONDS", "20")))


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    radius = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return radius * 2 * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1 - a)))


def compute_eta_minutes(prep_minutes: Optional[int], restaurant: Optional[Restaurant], address: Optional[Address]) -> tuple[int, Optional[float]]:
    base_prep = int(prep_minutes or 20)
    if (
        restaurant and address
        and restaurant.lat is not None and restaurant.lng is not None
        and address.lat is not None and address.lng is not None
    ):
        dist = haversine_km(restaurant.lat, restaurant.lng, address.lat, address.lng)
        travel = max(5, round(dist * 3.5 + 5))
        return base_prep + travel, round(dist, 2)
    return base_prep + 12, None


def default_address_for(db: Session, user: User) -> Optional[Address]:
    return (
        db.query(Address)
        .filter(Address.user_id == user.id)
        .order_by(Address.is_default.desc())
        .first()
    )


def advance_order_status(db: Session, order: Order) -> Order:
    if order.status in {"CANCELLED", "DELIVERED"}:
        return order
    created = order.created_at
    if created is None:
        return order
    if created.tzinfo is None:
        created = created.replace(tzinfo=timezone.utc)
    elapsed = max(0.0, (datetime.now(timezone.utc) - created).total_seconds())
    target_index = min(len(ORDER_LIFECYCLE) - 1, int(elapsed // ORDER_STAGE_SECONDS))
    current_index = ORDER_LIFECYCLE.index(order.status) if order.status in ORDER_LIFECYCLE else 0
    if target_index > current_index:
        for step_index in range(current_index + 1, target_index + 1):
            next_status = ORDER_LIFECYCLE[step_index]
            db.add(OrderEvent(id=str(uuid.uuid4()), order_id=order.id, status=next_status))
        order.status = ORDER_LIFECYCLE[target_index]
        db.commit()
        db.refresh(order)
    return order


def user_order_preferences(db: Session, user: User) -> dict:
    orders = (
        db.query(Order)
        .filter(Order.user_id == user.id, Order.status != "CANCELLED")
        .order_by(Order.created_at.desc())
        .limit(10)
        .all()
    )
    if not orders:
        return {}
    restaurant_counts: dict[str, int] = {}
    dish_counts: dict[str, int] = {}
    for order in orders:
        restaurant = db.get(Restaurant, order.restaurant_id)
        if restaurant:
            restaurant_counts[restaurant.name] = restaurant_counts.get(restaurant.name, 0) + 1
        for item in order.items:
            dish_counts[item.name] = dish_counts.get(item.name, 0) + item.quantity
    fav_restaurants = sorted(restaurant_counts, key=restaurant_counts.get, reverse=True)[:3]
    fav_dishes = sorted(dish_counts, key=dish_counts.get, reverse=True)[:5]
    return {"favorite_restaurants": fav_restaurants, "usual_dishes": fav_dishes}


def _normalize_food_query(raw: str) -> str:
    text = str(raw or "").lower().strip()
    typos = {
        "biriyani": "biryani",
        "briyani": "biryani",
        "birani": "biryani",
        "byriani": "biryani",
        "chiken": "chicken",
        "chickn": "chicken",
        "panir": "paneer",
        "panner": "paneer",
        "dossa": "dosa",
        "dosai": "dosa",
        "idly": "idli",
        "uttappam": "uttapam",
        "chole": "chana",
        "rotti": "roti",
        "naans": "naan",
    }
    words = [typos.get(w, w) for w in text.replace("-", " ").split() if w]
    return " ".join(words)


def _apply_dish_query(query, dish_query: Optional[str]):
    if not dish_query:
        return query
    normalized = _normalize_food_query(dish_query)
    if not normalized:
        return query
    tokens = [t for t in normalized.split() if len(t) >= 2]
    if not tokens:
        return query
    for token in tokens:
        query = query.filter(
            or_(
                func.lower(Dish.name).contains(token),
                func.lower(Restaurant.name).contains(token),
                func.lower(Restaurant.cuisine).contains(token),
            )
        )
    return query


def diet_allowed(dish: Dish, diet: str):
    diet = (diet or "veg").lower()
    if diet in {"veg", "vegetarian"}:
        return dish.veg_type == "veg"
    if diet == "jain":
        return dish.veg_type == "veg" and bool(dish.jain_friendly)
    if diet == "eggetarian":
        return dish.veg_type in {"veg", "egg"}
    return True


def allergen_allowed(dish: Dish, allergens: list[str]):
    values = {str(v).lower() for v in (dish.allergens or [])}
    blocked = {str(v).lower() for v in allergens}
    return not bool(values & blocked)


def validate_dish(db: Session, dish_id: str, user: User):
    dish = db.get(Dish, dish_id)
    if not dish:
        raise HTTPException(404, "Dish not found")
    if not diet_allowed(dish, user.diet):
        raise HTTPException(400, "Dish conflicts with dietary preference")
    if not allergen_allowed(dish, user.allergens or []):
        raise HTTPException(400, "Dish contains a declared allergen")
    restaurant = db.get(Restaurant, dish.restaurant_id)
    if not restaurant or not restaurant.is_open:
        raise HTTPException(400, "Restaurant is currently closed")
    return dish, restaurant


def cart_payload(db: Session, user: User):
    cart = get_cart(db, user)
    rows = db.query(CartItem).filter(CartItem.cart_id == cart.id).all()
    items = []
    subtotal = 0.0
    restaurants_seen: dict[str, dict] = {}
    for row in rows:
        dish = db.get(Dish, row.dish_id)
        if not dish:
            continue
        restaurant = db.get(Restaurant, dish.restaurant_id)
        if restaurant:
            restaurants_seen[restaurant.id] = {
                "id": restaurant.id,
                "name": restaurant.name,
                "city": restaurant.city,
                "cuisine": restaurant.cuisine,
            }
        line = {
            "id": row.id,
            "dish_id": dish.id,
            "name": dish.name,
            "price": dish.price,
            "quantity": row.quantity,
            "line_total": round(dish.price * row.quantity, 2),
            "veg_type": dish.veg_type,
            "preparation_minutes": dish.prep_minutes,
            "restaurant_id": restaurant.id if restaurant else dish.restaurant_id,
            "restaurant_name": restaurant.name if restaurant else "",
            "cuisine": restaurant.cuisine if restaurant else "",
        }
        subtotal += line["line_total"]
        items.append(line)
    active_restaurant = next(iter(restaurants_seen.values())) if len(restaurants_seen) == 1 else None
    return {
        "cart_id": cart.id,
        "restaurant": active_restaurant,
        "items": items,
        "subtotal": round(subtotal, 2),
        "delivery_fee": 49,
        "total": round(subtotal + 49, 2),
    }


def profile_payload(user: User):
    return {
        "id": user.id, "name": user.name, "email": user.email, "city": user.city,
        "diet": user.diet, "allergens": user.allergens or [], "budget": user.budget,
    }


@app.on_event("startup")
def startup():
    auto_create_tables = os.getenv("AUTO_CREATE_TABLES", "true").strip().lower()
    if auto_create_tables not in {"true", "false"}:
        raise ValueError("AUTO_CREATE_TABLES must be 'true' or 'false'")
    if auto_create_tables == "true":
        Base.metadata.create_all(bind=engine)
    auto_seed_if_empty = os.getenv("AUTO_SEED_IF_EMPTY", "true").strip().lower()
    if auto_seed_if_empty not in {"true", "false"}:
        raise ValueError("AUTO_SEED_IF_EMPTY must be 'true' or 'false'")
    if auto_seed_if_empty == "true":
        seed_if_empty()


@app.get("/api/health")
def health(db: Session = Depends(get_db)):
    db.execute(func.now())
    return {
        "status": "ok",
        "database": "connected",
        "ai": gemini_status(),
        "meal_context": current_meal_context(),
    }


@app.post("/api/auth/signup")
def signup(payload: SignupIn, db: Session = Depends(get_db)):
    if db.query(User).filter(func.lower(User.email) == payload.email.lower()).first():
        raise HTTPException(409, "Email already registered")
    user = User(
        id=str(uuid.uuid4()), name=payload.name, email=payload.email.lower(),
        password_hash=pbkdf2_sha256.hash(payload.password), city=payload.city,
        diet="veg", allergens=[], budget=None
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return {"access_token": create_token(user.id), "token_type": "bearer", "user": profile_payload(user)}


@app.post("/api/auth/login")
def login(payload: LoginIn, db: Session = Depends(get_db)):
    user = db.query(User).filter(func.lower(User.email) == payload.email.lower()).first()
    if not user or not pbkdf2_sha256.verify(payload.password, user.password_hash):
        raise HTTPException(401, "Invalid email or password")
    return {"access_token": create_token(user.id), "token_type": "bearer", "user": profile_payload(user)}


@app.get("/api/auth/me")
def me(user: User = Depends(current_user)):
    return profile_payload(user)


@app.patch("/api/profile")
def update_profile(payload: ProfileIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    for field in ("name", "city", "diet", "allergens", "budget"):
        value = getattr(payload, field)
        if value is not None:
            setattr(user, field, value)
    db.commit()
    db.refresh(user)
    return profile_payload(user)


@app.post("/api/eval/token")
def eval_token(payload: EvalProfileIn, db: Session = Depends(get_db)):
    user = User(
        id=str(uuid.uuid4()),
        name="Evaluation User",
        email=f"eval-{uuid.uuid4().hex}@twiggy.local",
        password_hash=pbkdf2_sha256.hash(uuid.uuid4().hex),
        city=payload.city,
        diet=payload.diet,
        allergens=payload.allergens,
        budget=payload.budget,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    tok = create_token(user.id)
    return {"token": tok, "access_token": tok, "token_type": "bearer", "user": profile_payload(user)}


@app.get("/api/profile/addresses")
def addresses(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return db.query(Address).filter(Address.user_id == user.id).all()


@app.post("/api/profile/addresses")
def add_address(payload: AddressIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if payload.is_default:
        db.query(Address).filter(Address.user_id == user.id).update({"is_default": False})
    address = Address(id=str(uuid.uuid4()), user_id=user.id, **payload.model_dump())
    db.add(address)
    db.commit()
    db.refresh(address)
    return address


@app.get("/api/restaurants")
def restaurants(
    city: Optional[str] = None, cuisine: Optional[str] = None, open_only: bool = False,
    rating: Optional[float] = None, price_band: Optional[int] = None,
    q: Optional[str] = None, page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
):
    query = db.query(Restaurant)
    if city:
        query = query.filter(func.lower(Restaurant.city) == city.lower())
    if cuisine:
        query = query.filter(func.lower(Restaurant.cuisine) == cuisine.lower())
    if open_only:
        query = query.filter(Restaurant.is_open.is_(True))
    if rating:
        query = query.filter(Restaurant.rating >= rating)
    if price_band:
        query = query.filter(Restaurant.price_band == price_band)
    if q:
        query = query.filter(or_(func.lower(Restaurant.name).contains(q.lower()), func.lower(Restaurant.cuisine).contains(q.lower())))
    total = query.count()
    rows = query.order_by(Restaurant.rating.desc().nullslast()).offset((page - 1) * page_size).limit(page_size).all()
    restaurant_ids = [row.id for row in rows]
    starting_prices = {
        restaurant_id: price
        for restaurant_id, price in db.query(Dish.restaurant_id, func.min(Dish.price))
        .filter(Dish.restaurant_id.in_(restaurant_ids))
        .group_by(Dish.restaurant_id)
        .all()
    } if restaurant_ids else {}
    items = []
    for row in rows:
        item = {column.name: getattr(row, column.name) for column in Restaurant.__table__.columns}
        item["starting_price"] = starting_prices.get(row.id)
        items.append(item)
    return {"items": items, "total": total, "page": page, "page_size": page_size}


@app.get("/api/restaurants/{restaurant_id}")
def restaurant_detail(restaurant_id: str, db: Session = Depends(get_db)):
    row = db.get(Restaurant, restaurant_id)
    if not row:
        raise HTTPException(404, "Restaurant not found")
    item = {column.name: getattr(row, column.name) for column in Restaurant.__table__.columns}
    item["starting_price"] = db.query(func.min(Dish.price)).filter(Dish.restaurant_id == row.id).scalar()
    return item


@app.get("/api/restaurants/{restaurant_id}/menu")
def restaurant_menu(restaurant_id: str, category: Optional[str] = None, db: Session = Depends(get_db)):
    if not db.get(Restaurant, restaurant_id):
        raise HTTPException(404, "Restaurant not found")
    query = db.query(Dish).filter(Dish.restaurant_id == restaurant_id)
    if category:
        query = query.filter(func.lower(Dish.veg_type) == category.lower())
    return query.order_by(Dish.rating.desc().nullslast()).all()


@app.get("/api/search")
def search(
    q: Optional[str] = None, city: Optional[str] = None, cuisine: Optional[str] = None,
    veg: Optional[bool] = None, jain_only: bool = False, max_spice: Optional[int] = None,
    max_price: Optional[float] = None, max_eta: Optional[int] = None, rating: Optional[float] = None,
    open_only: bool = False, db: Session = Depends(get_db), user: User = Depends(current_user),
):
    query = db.query(Dish).join(Restaurant, Dish.restaurant_id == Restaurant.id)
    if city:
        query = query.filter(func.lower(Restaurant.city) == city.lower())
    if cuisine:
        query = query.filter(func.lower(Restaurant.cuisine) == cuisine.lower())
    if q:
        query = query.filter(or_(func.lower(Dish.name).contains(q.lower()), func.lower(Restaurant.name).contains(q.lower())))
    if veg:
        query = query.filter(Dish.veg_type == "veg")
    if jain_only:
        query = query.filter(Dish.jain_friendly.is_(True), Dish.veg_type == "veg")
    if max_spice is not None:
        query = query.filter(Dish.spice_level <= max_spice)
    if max_price is not None:
        query = query.filter(Dish.price <= max_price)
    if rating is not None:
        query = query.filter(Dish.rating >= rating)
    if open_only:
        query = query.filter(Restaurant.is_open.is_(True))
    address = default_address_for(db, user)
    rows = query.limit(150).all()
    restaurant_ids = {dish.restaurant_id for dish in rows}
    restaurant_map = {
        r.id: r for r in db.query(Restaurant).filter(Restaurant.id.in_(restaurant_ids)).all()
    } if restaurant_ids else {}
    results = []
    for dish in rows:
        if not (diet_allowed(dish, user.diet) and allergen_allowed(dish, user.allergens or [])):
            continue
        restaurant = restaurant_map.get(dish.restaurant_id)
        eta, distance_km = compute_eta_minutes(dish.prep_minutes, restaurant, address)
        if max_eta is not None and eta > max_eta:
            continue
        payload = {col.name: getattr(dish, col.name) for col in Dish.__table__.columns}
        payload["eta_minutes"] = eta
        payload["distance_km"] = distance_km
        results.append(payload)
    return results


@app.get("/api/cart")
def view_cart(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return cart_payload(db, user)


@app.post("/api/cart/items")
def add_cart_item(payload: CartItemIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    dish, restaurant = validate_dish(db, payload.dish_id, user)
    cart = get_cart(db, user)
    existing_items = db.query(CartItem).filter(CartItem.cart_id == cart.id).all()
    for item in existing_items:
        existing_dish = db.get(Dish, item.dish_id)
        if existing_dish and existing_dish.restaurant_id != restaurant.id:
            raise HTTPException(400, "A cart can contain dishes from only one restaurant. Clear your cart first to switch restaurants.")
    row = db.query(CartItem).filter(CartItem.cart_id == cart.id, CartItem.dish_id == dish.id).first()
    if row:
        row.quantity = min(row.quantity + payload.quantity, 20)
    else:
        row = CartItem(id=str(uuid.uuid4()), cart_id=cart.id, dish_id=dish.id, quantity=payload.quantity)
        db.add(row)
    db.commit()
    return cart_payload(db, user)


@app.patch("/api/cart/items/{item_id}")
def update_cart_item(item_id: str, payload: CartQuantityIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    cart = get_cart(db, user)
    row = db.query(CartItem).filter(CartItem.id == item_id, CartItem.cart_id == cart.id).first()
    if not row:
        raise HTTPException(404, "Cart item not found")
    row.quantity = payload.quantity
    db.commit()
    return cart_payload(db, user)


@app.delete("/api/cart/items/{item_id}")
def remove_cart_item(item_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    cart = get_cart(db, user)
    row = db.query(CartItem).filter(CartItem.id == item_id, CartItem.cart_id == cart.id).first()
    if not row:
        raise HTTPException(404, "Cart item not found")
    db.delete(row)
    db.commit()
    return cart_payload(db, user)


@app.delete("/api/cart")
def clear_cart(user: User = Depends(current_user), db: Session = Depends(get_db)):
    cart = get_cart(db, user)
    db.query(CartItem).filter(CartItem.cart_id == cart.id).delete()
    db.commit()
    return cart_payload(db, user)


def revalidate_cart(db: Session, user: User):
    cart = cart_payload(db, user)
    if not cart["items"]:
        raise HTTPException(400, "Cart is empty")
    restaurant_ids = set()
    for item in cart["items"]:
        dish, restaurant = validate_dish(db, item["dish_id"], user)
        restaurant_ids.add(restaurant.id)
    if len(restaurant_ids) != 1:
        raise HTTPException(400, "A cart can contain dishes from only one restaurant")
    return cart, next(iter(restaurant_ids))


@app.post("/api/orders/preview")
def order_preview(user: User = Depends(current_user), db: Session = Depends(get_db)):
    cart, restaurant_id = revalidate_cart(db, user)
    confirmation_id = str(uuid.uuid4())
    row = Confirmation(
        id=confirmation_id, user_id=user.id, cart_snapshot=cart,
        subtotal=cart["subtotal"], expires_at=datetime.now(timezone.utc) + timedelta(minutes=10),
    )
    db.add(row)
    db.commit()
    restaurant = db.get(Restaurant, restaurant_id)
    address = default_address_for(db, user)
    max_prep = max((item["preparation_minutes"] for item in cart["items"]), default=20)
    eta, _ = compute_eta_minutes(max_prep, restaurant, address)
    return {
        "confirmation_id": confirmation_id,
        "expires_in_seconds": 600,
        "requires_extra_confirmation": cart["total"] > 2000,
        "restaurant": {
            "id": restaurant.id,
            "name": restaurant.name,
            "city": restaurant.city,
            "cuisine": restaurant.cuisine,
        } if restaurant else None,
        "estimated_delivery_minutes": eta,
        "summary": cart,
    }


@app.post("/api/orders")
def place_order(
    confirmation_id: str = Query(...), address_id: Optional[str] = None,
    user: User = Depends(current_user), db: Session = Depends(get_db),
):
    confirmation = db.get(Confirmation, confirmation_id)
    if not confirmation or confirmation.user_id != user.id:
        raise HTTPException(404, "Confirmation ID not found")
    if confirmation.used:
        raise HTTPException(400, "Confirmation ID has already been used")
    expires = confirmation.expires_at
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)
    if expires <= datetime.now(timezone.utc):
        raise HTTPException(400, "Confirmation ID has expired")
    cart, restaurant_id = revalidate_cart(db, user)
    if abs(cart["subtotal"] - confirmation.subtotal) > 0.01:
        raise HTTPException(409, "Cart changed; request a new preview")
    if address_id:
        address = db.get(Address, address_id)
        if not address or address.user_id != user.id:
            raise HTTPException(404, "Address not found")
    else:
        address = db.query(Address).filter(Address.user_id == user.id, Address.is_default.is_(True)).first()
    restaurant = db.get(Restaurant, restaurant_id)
    max_prep = max((item["preparation_minutes"] for item in cart["items"]), default=20)
    eta, _ = compute_eta_minutes(max_prep, restaurant, address)
    order = Order(
        id=f"TG-{uuid.uuid4().hex[:8].upper()}", user_id=user.id, restaurant_id=restaurant_id,
        address_id=address.id if address else None, status="PLACED",
        subtotal=cart["subtotal"], delivery_fee=cart["delivery_fee"], total=cart["total"],
        estimated_delivery_minutes=eta,
    )
    db.add(order)
    db.flush()
    for item in cart["items"]:
        db.add(OrderItem(
            id=str(uuid.uuid4()), order_id=order.id, dish_id=item["dish_id"],
            name=item["name"], quantity=item["quantity"], unit_price=item["price"],
        ))
    db.add(OrderEvent(id=str(uuid.uuid4()), order_id=order.id, status="PLACED"))
    confirmation.used = True
    db.query(CartItem).filter(CartItem.cart_id == get_cart(db, user).id).delete()
    db.commit()
    db.refresh(order)
    return order_payload(db, order)


def order_payload(db: Session, order: Order):
    restaurant = db.get(Restaurant, order.restaurant_id)
    items = db.query(OrderItem).filter(OrderItem.order_id == order.id).all()
    events = db.query(OrderEvent).filter(OrderEvent.order_id == order.id).order_by(OrderEvent.created_at).all()
    return {
        "id": order.id, "restaurant": {"id": restaurant.id, "name": restaurant.name, "is_open": restaurant.is_open},
        "status": order.status, "subtotal": order.subtotal, "delivery_fee": order.delivery_fee,
        "total": order.total, "estimated_delivery_minutes": order.estimated_delivery_minutes,
        "items": [{"dish_id": item.dish_id, "name": item.name, "quantity": item.quantity, "unit_price": item.unit_price} for item in items],
        "events": [{"status": e.status, "created_at": e.created_at.isoformat()} for e in events],
        "created_at": order.created_at.isoformat(),
    }


@app.get("/api/orders")
def list_orders(user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.query(Order).filter(Order.user_id == user.id).order_by(Order.created_at.desc()).all()
    for row in rows:
        advance_order_status(db, row)
    return [order_payload(db, row) for row in rows]


@app.get("/api/orders/{order_id}")
def get_order(order_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    order = db.get(Order, order_id)
    if not order or order.user_id != user.id:
        raise HTTPException(404, "Order not found")
    advance_order_status(db, order)
    return order_payload(db, order)


@app.post("/api/orders/{order_id}/advance")
def advance_order(order_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    order = db.get(Order, order_id)
    if not order or order.user_id != user.id:
        raise HTTPException(404, "Order not found")
    if order.status in {"CANCELLED", "DELIVERED"}:
        return order_payload(db, order)
    idx = ORDER_LIFECYCLE.index(order.status) if order.status in ORDER_LIFECYCLE else 0
    if idx < len(ORDER_LIFECYCLE) - 1:
        order.status = ORDER_LIFECYCLE[idx + 1]
        db.add(OrderEvent(id=str(uuid.uuid4()), order_id=order.id, status=order.status))
        db.commit()
        db.refresh(order)
    return order_payload(db, order)


@app.post("/api/orders/{order_id}/cancel")
def cancel_order(order_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    order = db.get(Order, order_id)
    if not order or order.user_id != user.id:
        raise HTTPException(404, "Order not found")
    advance_order_status(db, order)
    if order.status not in {"PLACED", "ACCEPTED", "CONFIRMED", "PREPARING"}:
        raise HTTPException(400, "Order can no longer be cancelled")
    order.status = "CANCELLED"
    db.add(OrderEvent(id=str(uuid.uuid4()), order_id=order.id, status="CANCELLED"))
    db.commit()
    db.refresh(order)
    return order_payload(db, order)


@app.get("/api/orders/{order_id}/track")
def track_order(order_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    order = db.get(Order, order_id)
    if not order or order.user_id != user.id:
        raise HTTPException(404, "Order not found")
    advance_order_status(db, order)
    return {"order_id": order.id, "status": order.status, "estimated_delivery_minutes": order.estimated_delivery_minutes}


@app.get("/api/orders/{order_id}/stream")
def stream_order(order_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    import time as _time
    order = db.get(Order, order_id)
    if not order or order.user_id != user.id:
        raise HTTPException(404, "Order not found")
    order_id_val = order.id

    def events():
        last_status = None
        for _ in range(30):
            stream_db = SessionLocal()
            try:
                current = stream_db.get(Order, order_id_val)
                if not current:
                    break
                advance_order_status(stream_db, current)
                status = current.status
            finally:
                stream_db.close()
            if status != last_status:
                yield f"data: {status}\n\n"
                last_status = status
            if status in {"DELIVERED", "CANCELLED"}:
                break
            _time.sleep(2)
        yield "event: done\ndata: complete\n\n"

    return StreamingResponse(events(), media_type="text/event-stream")


def _build_chat_tool_handlers(db: Session, user: User):
    def tool_search_restaurants(args: dict):
        city = (args.get("city") or user.city or "Bengaluru").strip()
        cuisine = args.get("cuisine")
        dish_query = args.get("query")
        budget = args.get("budget")
        jain_only = bool(args.get("jain_only"))
        max_spice = args.get("max_spice")
        max_eta = args.get("max_eta")
        address = default_address_for(db, user)
        query = db.query(Dish).join(Restaurant).filter(Restaurant.is_open.is_(True))
        if city:
            query = query.filter(func.lower(Restaurant.city) == city.lower())
        if cuisine:
            query = query.filter(func.lower(Restaurant.cuisine) == str(cuisine).lower())
        query = _apply_dish_query(query, dish_query)
        if budget is not None:
            query = query.filter(Dish.price <= float(budget))
        if jain_only:
            query = query.filter(Dish.jain_friendly.is_(True), Dish.veg_type == "veg")
        if max_spice is not None:
            query = query.filter(Dish.spice_level <= int(max_spice))
        rows = [
            d for d in query.order_by(Dish.rating.desc().nullslast()).limit(150).all()
            if diet_allowed(d, user.diet) and allergen_allowed(d, user.allergens or [])
        ]
        restaurant_ids = {d.restaurant_id for d in rows}
        restaurant_map = {
            r.id: r for r in db.query(Restaurant).filter(Restaurant.id.in_(restaurant_ids)).all()
        } if restaurant_ids else {}
        results = []
        for d in rows:
            restaurant = restaurant_map.get(d.restaurant_id)
            eta, distance_km = compute_eta_minutes(d.prep_minutes, restaurant, address)
            if max_eta is not None and eta > int(max_eta):
                continue
            results.append({
                "dish_id": d.id,
                "name": d.name,
                "price": d.price,
                "rating": d.rating,
                "veg_type": d.veg_type,
                "jain_friendly": d.jain_friendly,
                "spice_level": d.spice_level,
                "allergens": d.allergens or [],
                "prep_minutes": d.prep_minutes,
                "eta_minutes": eta,
                "distance_km": distance_km,
                "restaurant_id": d.restaurant_id,
                "restaurant": restaurant.name if restaurant else "",
                "cuisine": restaurant.cuisine if restaurant else "",
                "city": restaurant.city if restaurant else "",
            })
            if len(results) >= 12:
                break
        return results

    def tool_get_menu(args: dict):
        rid = str(args.get("restaurant_id") or "")
        restaurant = db.get(Restaurant, rid)
        if not restaurant:
            raise HTTPException(404, "Restaurant not found")
        rows = [
            d for d in db.query(Dish).filter(Dish.restaurant_id == rid).order_by(Dish.rating.desc().nullslast()).all()
            if diet_allowed(d, user.diet) and allergen_allowed(d, user.allergens or [])
        ]
        return [
            {
                "dish_id": d.id,
                "name": d.name,
                "price": d.price,
                "veg_type": d.veg_type,
                "jain_friendly": d.jain_friendly,
                "spice_level": d.spice_level,
                "allergens": d.allergens or [],
                "rating": d.rating,
                "prep_minutes": d.prep_minutes,
                "restaurant_id": restaurant.id,
                "restaurant": restaurant.name,
            }
            for d in rows[:25]
        ]

    def tool_add_to_cart(args: dict):
        dish_id = str(args.get("dish_id") or "")
        quantity = max(1, min(20, int(args.get("quantity") or 1)))
        return add_cart_item(CartItemIn(dish_id=dish_id, quantity=quantity), user, db)

    def tool_view_cart(_args: dict):
        return cart_payload(db, user)

    def tool_preview_order(_args: dict):
        return order_preview(user, db)

    def tool_list_orders(_args: dict):
        orders = db.query(Order).filter(Order.user_id == user.id).order_by(Order.created_at.desc()).limit(10).all()
        out = []
        for o in orders:
            advance_order_status(db, o)
            restaurant = db.get(Restaurant, o.restaurant_id)
            out.append({
                "order_id": o.id,
                "status": o.status,
                "total": o.total,
                "estimated_delivery_minutes": o.estimated_delivery_minutes,
                "restaurant": restaurant.name if restaurant else "",
                "created_at": o.created_at.isoformat() if o.created_at else None,
            })
        return out

    def tool_track_order(args: dict):
        oid = str(args.get("order_id") or "")
        order = db.get(Order, oid)
        if not order or order.user_id != user.id:
            raise HTTPException(404, "Order not found")
        advance_order_status(db, order)
        return {
            "order_id": order.id,
            "status": order.status,
            "total": order.total,
            "estimated_delivery_minutes": order.estimated_delivery_minutes,
            "events": [{"status": e.status, "created_at": e.created_at.isoformat() if e.created_at else None} for e in order.events],
        }

    def tool_cancel_order(args: dict):
        oid = str(args.get("order_id") or "")
        return cancel_order(oid, user, db)

    return {
        "search_restaurants": tool_search_restaurants,
        "get_menu": tool_get_menu,
        "add_to_cart": tool_add_to_cart,
        "view_cart": tool_view_cart,
        "preview_order": tool_preview_order,
        "list_orders": tool_list_orders,
        "track_order": tool_track_order,
        "cancel_order": tool_cancel_order,
    }


def _fallback_chat(payload: ChatIn, user: User, db: Session):
    text = payload.message.lower()
    trace = []

    if any(word in text for word in ("place order", "checkout", "place my order")):
        trace.append({"tool": "preview_order", "status": "called"})
        try:
            preview = order_preview(user, db)
            trace[-1]["status"] = "succeeded"
            return {"reply": f"Here is the preview: ₹{preview['summary']['total']:.0f}. Please explicitly confirm to place the order.", "preview": preview, "tool_calls": trace, "provider": "fallback"}
        except HTTPException as exc:
            return {"reply": exc.detail, "tool_calls": trace, "provider": "fallback"}
    if text.strip() in {"yes", "confirm", "place it", "confirm order"}:
        return {"reply": "Please create an order preview first, then confirm it using the checkout confirmation ID.", "tool_calls": trace, "provider": "fallback"}
    if "add " in text or "two " in text or " masala dosa" in text:
        dish = db.query(Dish).join(Restaurant).filter(
            func.lower(Dish.name).contains("masala dosa"),
            func.lower(Restaurant.city) == (user.city or "bengaluru").lower()
        ).first()
        quantity = 2 if "two " in text or "2 " in text else 1
        if dish:
            trace.append({"tool": "add_to_cart", "arguments": {"dish_id": dish.id, "quantity": quantity}})
            try:
                result = add_cart_item(CartItemIn(dish_id=dish.id, quantity=quantity), user, db)
                trace[-1]["status"] = "succeeded"
                return {"reply": f"Added {quantity} × {dish.name} to your cart.", "cart": result, "tool_calls": trace, "provider": "fallback"}
            except HTTPException as exc:
                return {"reply": exc.detail, "tool_calls": trace, "provider": "fallback"}

    query = db.query(Dish).join(Restaurant).filter(func.lower(Restaurant.city) == (user.city or "bengaluru").lower())
    budget = None
    import re
    match = re.search(r"(?:under|below)\s*₹?\s*(\d+)", text)
    if match:
        budget = float(match.group(1))
    elif user.budget:
        budget = float(user.budget)
    if budget:
        query = query.filter(Dish.price <= budget)
    if "chicken" in text:
        query = query.filter(func.lower(Dish.name).contains("chicken"))
    elif "dosa" in text:
        query = query.filter(func.lower(Dish.name).contains("dosa"))
    elif "biryani" in text:
        query = query.filter(func.lower(Dish.name).contains("biryani"))
    rows = query.limit(20).all()
    rows = [dish for dish in rows if diet_allowed(dish, user.diet) and allergen_allowed(dish, user.allergens or [])]
    trace.append({"tool": "search_restaurants", "status": "succeeded", "result_count": len(rows)})
    if not rows:
        return {"reply": "I could not find an option that is safe for your diet and allergens. Try changing the cuisine or budget.", "tool_calls": trace, "provider": "fallback"}
    options = []
    for dish in rows[:5]:
        restaurant = db.get(Restaurant, dish.restaurant_id)
        options.append({"dish_id": dish.id, "name": dish.name, "price": dish.price, "restaurant": restaurant.name})
    return {"reply": "Here are safe options that match your preferences:", "options": options, "tool_calls": trace, "provider": "fallback"}


@app.post("/api/chat")
def chat(payload: ChatIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if is_gemini_configured():
        handlers = _build_chat_tool_handlers(db, user)
        try:
            enriched_profile = profile_payload(user)
            enriched_profile.update(user_order_preferences(db, user))
            return run_gemini_chat(
                message=payload.message,
                user_profile=enriched_profile,
                tool_handlers=handlers,
                previous_interaction_id=payload.previous_interaction_id,
            )
        except Exception:
            logging.getLogger(__name__).exception("Gemini chat failed; falling back to deterministic assistant")
    return _fallback_chat(payload, user, db)


@app.post("/api/chat/stream")
def chat_stream(payload: ChatIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    import json as _json
    user_id = user.id

    def event_stream():
        stream_db = SessionLocal()
        try:
            stream_user = stream_db.get(User, user_id)
            if not stream_user:
                yield f"event: error\ndata: {_json.dumps({'detail': 'User not found'})}\n\n"
                return
            if is_gemini_configured():
                handlers = _build_chat_tool_handlers(stream_db, stream_user)
                enriched_profile = profile_payload(stream_user)
                enriched_profile.update(user_order_preferences(stream_db, stream_user))
                try:
                    for ev in stream_gemini_chat(
                        message=payload.message,
                        user_profile=enriched_profile,
                        tool_handlers=handlers,
                        previous_interaction_id=payload.previous_interaction_id,
                    ):
                        yield f"event: {ev['event']}\ndata: {_json.dumps(ev['data'], default=str)}\n\n"
                    return
                except Exception:
                    logging.getLogger(__name__).exception("Streaming Gemini chat failed; falling back")
            fallback = _fallback_chat(payload, stream_user, stream_db)
            for t in fallback.get("tool_calls") or []:
                yield f"event: tool\ndata: {_json.dumps(t, default=str)}\n\n"
            yield f"event: delta\ndata: {_json.dumps({'text': fallback['reply']})}\n\n"
            yield f"event: final\ndata: {_json.dumps(fallback, default=str)}\n\n"
        finally:
            stream_db.close()

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.post("/mcp")
def mcp_endpoint(
    payload: dict,
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db),
):
    method = payload.get("method")
    request_id = payload.get("id")
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "Bearer authentication required")
    token = authorization.split(" ", 1)[1]
    try:
        claims = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        user = db.get(User, claims["sub"])
    except (JWTError, KeyError):
        raise HTTPException(401, "Invalid or expired token")
    if not user:
        raise HTTPException(401, "User not found")

    if method == "initialize":
        return {"jsonrpc": "2.0", "id": request_id, "result": {
            "protocolVersion": "2025-03-26", "capabilities": {"tools": {}},
            "serverInfo": {"name": "Twiggy Genie Commerce", "version": "1.0.0"},
        }}
    if method == "ping":
        return {"jsonrpc": "2.0", "id": request_id, "result": {}}
    if method == "tools/list":
        tools = [
            ("search_restaurants", "Search safe restaurants and dishes.", {"type": "object", "properties": {"city": {"type": "string"}, "cuisine": {"type": "string"}, "query": {"type": "string"}, "budget": {"type": "number"}, "jain_only": {"type": "boolean"}, "max_spice": {"type": "integer"}, "max_eta": {"type": "integer"}}}),
            ("get_menu", "Get a restaurant menu.", {"type": "object", "properties": {"restaurant_id": {"type": "string"}}, "required": ["restaurant_id"]}),
            ("add_to_cart", "Add a dish to the authenticated cart.", {"type": "object", "properties": {"dish_id": {"type": "string"}, "quantity": {"type": "integer"}}, "required": ["dish_id"]}),
            ("view_cart", "View the authenticated user's cart.", {"type": "object", "properties": {}}),
            ("preview_order", "Create a short-lived confirmation ID.", {"type": "object", "properties": {}}),
            ("place_order", "Place an order using an unexpired confirmation ID.", {"type": "object", "properties": {"confirmation_id": {"type": "string"}}, "required": ["confirmation_id"]}),
            ("track_order", "Track an owned order.", {"type": "object", "properties": {"order_id": {"type": "string"}}, "required": ["order_id"]}),
            ("cancel_order", "Cancel an eligible owned order.", {"type": "object", "properties": {"order_id": {"type": "string"}}, "required": ["order_id"]}),
        ]
        return {"jsonrpc": "2.0", "id": request_id, "result": {"tools": [
            {"name": name, "description": description, "inputSchema": schema}
            for name, description, schema in tools
        ]}}
    if method == "tools/call":
        params = payload.get("params") or {}
        name = params.get("name")
        args = params.get("arguments") or {}
        try:
            if name == "search_restaurants":
                city = args.get("city") or user.city
                cuisine = args.get("cuisine")
                dish_query = args.get("query")
                budget = args.get("budget")
                jain_only = bool(args.get("jain_only"))
                max_spice = args.get("max_spice")
                max_eta = args.get("max_eta")
                address = default_address_for(db, user)
                query = db.query(Dish).join(Restaurant).filter(Restaurant.is_open.is_(True))
                if city:
                    query = query.filter(func.lower(Restaurant.city) == city.lower())
                if cuisine:
                    query = query.filter(func.lower(Restaurant.cuisine) == cuisine.lower())
                query = _apply_dish_query(query, dish_query)
                if budget is not None:
                    query = query.filter(Dish.price <= float(budget))
                if jain_only:
                    query = query.filter(Dish.jain_friendly.is_(True), Dish.veg_type == "veg")
                if max_spice is not None:
                    query = query.filter(Dish.spice_level <= int(max_spice))
                raw_rows = query.limit(150).all()
                restaurant_ids = {d.restaurant_id for d in raw_rows}
                restaurant_map = {
                    r.id: r for r in db.query(Restaurant).filter(Restaurant.id.in_(restaurant_ids)).all()
                } if restaurant_ids else {}
                result = []
                for d in raw_rows:
                    if not (diet_allowed(d, user.diet) and allergen_allowed(d, user.allergens or [])):
                        continue
                    restaurant = restaurant_map.get(d.restaurant_id)
                    eta, distance_km = compute_eta_minutes(d.prep_minutes, restaurant, address)
                    if max_eta is not None and eta > int(max_eta):
                        continue
                    result.append({
                        "dish_id": d.id, "name": d.name, "price": d.price,
                        "veg_type": d.veg_type, "jain_friendly": d.jain_friendly,
                        "spice_level": d.spice_level, "allergens": d.allergens or [],
                        "eta_minutes": eta, "distance_km": distance_km,
                        "restaurant_id": d.restaurant_id, "restaurant": restaurant.name if restaurant else "",
                    })
                    if len(result) >= 20:
                        break
            elif name == "get_menu":
                rid = args["restaurant_id"]
                result = [d for d in db.query(Dish).filter(Dish.restaurant_id == rid).all() if diet_allowed(d, user.diet) and allergen_allowed(d, user.allergens or [])]
                result = [{"id": d.id, "name": d.name, "price": d.price, "veg_type": d.veg_type, "allergens": d.allergens or []} for d in result]
            elif name == "add_to_cart":
                result = add_cart_item(CartItemIn(dish_id=args["dish_id"], quantity=args.get("quantity", 1)), user, db)
            elif name == "view_cart":
                result = cart_payload(db, user)
            elif name == "preview_order":
                result = order_preview(user, db)
            elif name == "place_order":
                result = place_order(args["confirmation_id"], args.get("address_id"), user, db)
            elif name == "track_order":
                result = track_order(args["order_id"], user, db)
            elif name == "cancel_order":
                result = cancel_order(args["order_id"], user, db)
            else:
                return {"jsonrpc": "2.0", "id": request_id, "error": {"code": -32601, "message": "Unknown tool"}}
            return {"jsonrpc": "2.0", "id": request_id, "result": {"content": [{"type": "text", "text": str(result)}], "structuredContent": result}}
        except HTTPException as exc:
            return {"jsonrpc": "2.0", "id": request_id, "error": {"code": -32000, "message": exc.detail}}
    return {"jsonrpc": "2.0", "id": request_id, "error": {"code": -32601, "message": "Method not found"}}

