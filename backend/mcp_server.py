import os
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional, List

from mcp.server.fastmcp import FastMCP, Context
from mcp.server.auth.provider import AccessToken, TokenVerifier
from mcp.server.auth.settings import AuthSettings
from jose import jwt, JWTError
from sqlalchemy.orm import Session

from backend.database import SessionLocal
from backend.models import User, Dish, Restaurant, Address, Cart, CartItem, Confirmation, Order, OrderItem, OrderEvent
import math

ORDER_LIFECYCLE = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]
ORDER_STAGE_SECONDS = max(5, int(os.getenv("ORDER_STAGE_SECONDS", "20")))
DIET_STRICTNESS = {"nonveg": 0, "eggetarian": 1, "veg": 2, "vegetarian": 2, "jain": 3}

JWT_SECRET = os.getenv("JWT_SECRET", "development-only-change-me")
MCP_PUBLIC_URL = (
    os.getenv("MCP_PUBLIC_URL")
    or os.getenv("RENDER_EXTERNAL_URL")
    or "http://127.0.0.1:8000"
).rstrip("/")


class JWTTokenVerifier(TokenVerifier):
    async def verify_token(self, token: str) -> AccessToken | None:
        try:
            payload = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
            user_id = payload["sub"]
            return AccessToken(token=token, client_id=user_id, scopes=["commerce"], subject=user_id)
        except (JWTError, KeyError):
            return None


mcp = FastMCP(
    "Twiggy Genie Commerce",
    instructions="Safe, authenticated food ordering tools for Twiggy Genie.",
    token_verifier=JWTTokenVerifier(),
    auth=AuthSettings(
        issuer_url=MCP_PUBLIC_URL,
        resource_server_url=f"{MCP_PUBLIC_URL}/mcp",
        required_scopes=["commerce"],
        validate_token_resource=False,
    ),
    stateless_http=True,
)


def db_user(context: Context) -> tuple[Session, User]:
    db = SessionLocal()
    request = getattr(context.request_context, "request", None)
    authorization = request.headers.get("authorization", "") if request else ""
    if not authorization.lower().startswith("bearer "):
        db.close()
        raise PermissionError("Bearer authentication required")
    token = authorization.split(" ", 1)[1]
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
        user = db.get(User, payload["sub"])
    except (JWTError, KeyError):
        db.close()
        raise PermissionError("Invalid or expired token")
    if not user:
        db.close()
        raise PermissionError("User not found")
    return db, user


def eta_minutes(prep_minutes: Optional[int], restaurant: Optional[Restaurant], address: Optional[Address]) -> tuple[int, Optional[float]]:
    base = int(prep_minutes or 20)
    if (
        restaurant and address
        and restaurant.lat is not None and restaurant.lng is not None
        and address.lat is not None and address.lng is not None
    ):
        p1, p2 = math.radians(restaurant.lat), math.radians(address.lat)
        dp, dl = math.radians(address.lat - restaurant.lat), math.radians(address.lng - restaurant.lng)
        a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
        dist = 6371.0 * 2 * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1 - a)))
        return base + max(5, round(dist * 3.5 + 5)), round(dist, 2)
    return base + 12, None


def advance_status(db: Session, order: Order) -> Order:
    if order.status in {"CANCELLED", "DELIVERED"} or order.created_at is None:
        return order
    created = order.created_at if order.created_at.tzinfo else order.created_at.replace(tzinfo=timezone.utc)
    elapsed = max(0.0, (datetime.now(timezone.utc) - created).total_seconds())
    target_idx = min(len(ORDER_LIFECYCLE) - 1, int(elapsed // ORDER_STAGE_SECONDS))
    current_idx = ORDER_LIFECYCLE.index(order.status) if order.status in ORDER_LIFECYCLE else 0
    if target_idx > current_idx:
        for i in range(current_idx + 1, target_idx + 1):
            db.add(OrderEvent(id=str(uuid.uuid4()), order_id=order.id, status=ORDER_LIFECYCLE[i]))
        order.status = ORDER_LIFECYCLE[target_idx]
        db.commit()
        db.refresh(order)
    return order


def allowed(dish: Dish, user: User, override_diet: Optional[str] = None) -> bool:
    saved_diet = (user.diet or "veg").lower()
    diet = saved_diet
    if override_diet:
        req = override_diet.lower()
        if DIET_STRICTNESS.get(req, 0) > DIET_STRICTNESS.get(saved_diet, 0):
            diet = req
    if diet == "jain":
        if dish.veg_type != "veg" or not dish.jain_friendly:
            return False
    elif diet in {"veg", "vegetarian"} and dish.veg_type != "veg":
        return False
    elif diet == "eggetarian" and dish.veg_type not in {"veg", "egg"}:
        return False
    blocked = {str(v).lower() for v in (user.allergens or [])}
    allergens = {str(v).lower() for v in (dish.allergens or [])}
    return not bool(blocked & allergens)


def cart_for(db: Session, user: User) -> dict:
    cart = db.query(Cart).filter(Cart.user_id == user.id).first()
    if not cart:
        cart = Cart(id=str(uuid.uuid4()), user_id=user.id)
        db.add(cart)
        db.commit()
        db.refresh(cart)
    rows = db.query(CartItem).filter(CartItem.cart_id == cart.id).all()
    items = []
    subtotal = 0.0
    restaurants_seen = {}
    for row in rows:
        dish = db.get(Dish, row.dish_id)
        if dish:
            restaurant = db.get(Restaurant, dish.restaurant_id)
            if restaurant:
                restaurants_seen[restaurant.id] = {"id": restaurant.id, "name": restaurant.name, "city": restaurant.city}
            line_total = dish.price * row.quantity
            subtotal += line_total
            items.append({
                "id": row.id, "dish_id": dish.id, "name": dish.name, "price": dish.price,
                "quantity": row.quantity, "line_total": line_total,
                "restaurant_id": dish.restaurant_id,
                "restaurant_name": restaurant.name if restaurant else "",
            })
    active_restaurant = next(iter(restaurants_seen.values())) if len(restaurants_seen) == 1 else None
    return {"cart_id": cart.id, "restaurant": active_restaurant, "items": items, "subtotal": subtotal, "delivery_fee": 49, "total": subtotal + 49}


@mcp.tool(description="Search restaurants and dishes for the authenticated user's city and restrictions.")
def search_restaurants(
    city: Optional[str] = None, cuisine: Optional[str] = None, query: Optional[str] = None,
    diet: Optional[str] = None, jain_only: bool = False, max_spice: Optional[int] = None,
    budget: Optional[float] = None, max_eta: Optional[int] = None, rating: Optional[float] = None,
    open_only: bool = True, context: Context = None
) -> dict:
    db, user = db_user(context)
    try:
        dish_rows = db.query(Dish).join(Restaurant)
        city = city or user.city
        if city:
            dish_rows = dish_rows.filter(Restaurant.city.ilike(city))
        if cuisine:
            dish_rows = dish_rows.filter(Restaurant.cuisine.ilike(cuisine))
        if query:
            dish_rows = dish_rows.filter(Dish.name.ilike(f"%{query}%"))
        if budget is not None:
            dish_rows = dish_rows.filter(Dish.price <= budget)
        if jain_only:
            dish_rows = dish_rows.filter(Dish.jain_friendly.is_(True), Dish.veg_type == "veg")
        if max_spice is not None:
            dish_rows = dish_rows.filter(Dish.spice_level <= max_spice)
        if rating is not None:
            dish_rows = dish_rows.filter(Restaurant.rating >= rating)
        if open_only:
            dish_rows = dish_rows.filter(Restaurant.is_open.is_(True))
        address = db.query(Address).filter(Address.user_id == user.id).order_by(Address.is_default.desc()).first()
        rows = dish_rows.limit(150).all()
        restaurant_ids = {dish.restaurant_id for dish in rows}
        restaurant_map = {
            r.id: r for r in db.query(Restaurant).filter(Restaurant.id.in_(restaurant_ids)).all()
        } if restaurant_ids else {}
        safe = []
        for dish in rows:
            if not allowed(dish, user, override_diet=diet):
                continue
            restaurant = restaurant_map.get(dish.restaurant_id)
            eta, dist_km = eta_minutes(dish.prep_minutes, restaurant, address)
            if max_eta is not None and eta > max_eta:
                continue
            safe.append({
                "id": dish.restaurant_id, "dish_id": dish.id, "dish_name": dish.name,
                "price": dish.price, "veg_type": dish.veg_type, "jain_friendly": dish.jain_friendly,
                "spice_level": dish.spice_level, "allergens": dish.allergens or [],
                "eta_minutes": eta, "distance_km": dist_km,
                "restaurant": restaurant.name if restaurant else "",
            })
            if len(safe) >= 20:
                break
        return {"restaurants": safe}
    finally:
        db.close()


@mcp.tool(description="Get the menu of a selected restaurant.")
def get_menu(restaurant_id: str, context: Context = None) -> dict:
    db, user = db_user(context)
    try:
        restaurant = db.get(Restaurant, restaurant_id)
        if not restaurant:
            return {"error": "Restaurant not found"}
        dishes = db.query(Dish).filter(Dish.restaurant_id == restaurant_id).all()
        return {"restaurant": {"id": restaurant.id, "name": restaurant.name, "is_open": restaurant.is_open},
                "menu": [{"id": d.id, "name": d.name, "price": d.price, "veg_type": d.veg_type,
                          "allergens": d.allergens or [], "jain_friendly": d.jain_friendly,
                          "prep_minutes": d.prep_minutes} for d in dishes if allowed(d, user)]}
    finally:
        db.close()


@mcp.tool(description="Add a dish to the authenticated user's cart.")
def add_to_cart(dish_id: str, quantity: int = 1, context: Context = None) -> dict:
    db, user = db_user(context)
    try:
        quantity = max(1, min(quantity, 20))
        dish = db.get(Dish, dish_id)
        if not dish:
            return {"error": "Dish not found"}
        restaurant = db.get(Restaurant, dish.restaurant_id)
        if not restaurant or not restaurant.is_open:
            return {"error": "Restaurant is closed"}
        if not allowed(dish, user):
            return {"error": "Dish conflicts with diet or allergens"}
        cart = db.query(Cart).filter(Cart.user_id == user.id).first()
        if not cart:
            cart = Cart(id=str(uuid.uuid4()), user_id=user.id)
            db.add(cart)
            db.commit()
        existing_items = db.query(CartItem).filter(CartItem.cart_id == cart.id).all()
        for existing in existing_items:
            existing_dish = db.get(Dish, existing.dish_id)
            if existing_dish and existing_dish.restaurant_id != dish.restaurant_id:
                return {"error": "A cart can contain dishes from only one restaurant"}
        row = db.query(CartItem).filter(CartItem.cart_id == cart.id, CartItem.dish_id == dish_id).first()
        if row:
            row.quantity = min(row.quantity + quantity, 20)
        else:
            db.add(CartItem(id=str(uuid.uuid4()), cart_id=cart.id, dish_id=dish_id, quantity=quantity))
        db.commit()
        return cart_for(db, user)
    finally:
        db.close()


@mcp.tool(description="Display the authenticated user's cart.")
def view_cart(context: Context = None) -> dict:
    db, user = db_user(context)
    try:
        return cart_for(db, user)
    finally:
        db.close()


@mcp.tool(description="Validate the cart and create a short-lived order confirmation ID.")
def preview_order(context: Context = None) -> dict:
    db, user = db_user(context)
    try:
        cart = cart_for(db, user)
        if not cart["items"]:
            return {"error": "Cart is empty"}
        restaurant_ids = set()
        for item in cart["items"]:
            dish = db.get(Dish, item["dish_id"])
            if not allowed(dish, user):
                return {"error": "Cart contains a dish that conflicts with diet or allergens"}
            restaurant_ids.add(dish.restaurant_id)
            restaurant = db.get(Restaurant, dish.restaurant_id)
            if not restaurant or not restaurant.is_open:
                return {"error": "Restaurant is closed"}
        if len(restaurant_ids) != 1:
            return {"error": "Cart must contain dishes from one restaurant"}
        confirmation_id = str(uuid.uuid4())
        db.add(Confirmation(id=confirmation_id, user_id=user.id, cart_snapshot=cart,
                            subtotal=cart["subtotal"], expires_at=datetime.now(timezone.utc) + timedelta(minutes=10)))
        db.commit()
        restaurant_obj = db.get(Restaurant, next(iter(restaurant_ids)))
        return {
            "confirmation_id": confirmation_id,
            "expires_in_seconds": 600,
            "requires_extra_confirmation": cart["total"] > 2000,
            "restaurant": {"id": restaurant_obj.id, "name": restaurant_obj.name, "city": restaurant_obj.city} if restaurant_obj else None,
            "summary": cart,
        }
    finally:
        db.close()


@mcp.tool(description="Place an order only with an unexpired, unused confirmation ID.")
def place_order(confirmation_id: str, address_id: Optional[str] = None, context: Context = None) -> dict:
    db, user = db_user(context)
    try:
        confirmation = db.get(Confirmation, confirmation_id)
        if not confirmation or confirmation.user_id != user.id:
            return {"error": "Confirmation ID not found"}
        if confirmation.used:
            return {"error": "Confirmation ID has already been used"}
        expires = confirmation.expires_at
        if expires.tzinfo is None:
            expires = expires.replace(tzinfo=timezone.utc)
        if expires <= datetime.now(timezone.utc):
            return {"error": "Confirmation ID has expired"}
        cart = cart_for(db, user)
        if abs(cart["subtotal"] - confirmation.subtotal) > 0.01:
            return {"error": "Cart changed; request a new preview"}
        restaurant_ids = {db.get(Dish, i["dish_id"]).restaurant_id for i in cart["items"]}
        if len(restaurant_ids) != 1:
            return {"error": "Cart must contain dishes from one restaurant"}
        rid = next(iter(restaurant_ids))
        restaurant = db.get(Restaurant, rid)
        if not restaurant or not restaurant.is_open:
            return {"error": "Restaurant is closed"}
        address = db.get(Address, address_id) if address_id else db.query(Address).filter(Address.user_id == user.id).order_by(Address.is_default.desc()).first()
        if address_id and (not address or address.user_id != user.id):
            return {"error": "Address not found"}
        max_prep = max(db.get(Dish, i["dish_id"]).prep_minutes or 20 for i in cart["items"])
        eta, _ = eta_minutes(max_prep, restaurant, address)
        order = Order(id=f"TG-{uuid.uuid4().hex[:8].upper()}", user_id=user.id, restaurant_id=rid,
                      address_id=address.id if address else None,
                      status="PLACED", subtotal=cart["subtotal"], delivery_fee=cart["delivery_fee"],
                      total=cart["total"], estimated_delivery_minutes=eta)
        db.add(order)
        db.flush()
        for item in cart["items"]:
            db.add(OrderItem(id=str(uuid.uuid4()), order_id=order.id, dish_id=item["dish_id"],
                             name=item["name"], quantity=item["quantity"], unit_price=item["price"]))
        db.add(OrderEvent(id=str(uuid.uuid4()), order_id=order.id, status="PLACED"))
        confirmation.used = True
        cart_row = db.query(Cart).filter(Cart.user_id == user.id).first()
        db.query(CartItem).filter(CartItem.cart_id == cart_row.id).delete()
        db.commit()
        return {"order_id": order.id, "status": "PLACED", "total": order.total,
                "estimated_delivery_minutes": eta}
    finally:
        db.close()


@mcp.tool(description="Return current status and estimated delivery for an owned order.")
def track_order(order_id: str, context: Context = None) -> dict:
    db, user = db_user(context)
    try:
        order = db.get(Order, order_id)
        if not order or order.user_id != user.id:
            return {"error": "Order not found"}
        advance_status(db, order)
        return {"order_id": order.id, "status": order.status,
                "estimated_delivery_minutes": order.estimated_delivery_minutes}
    finally:
        db.close()


@mcp.tool(description="Cancel an eligible owned order.")
def cancel_order(order_id: str, context: Context = None) -> dict:
    db, user = db_user(context)
    try:
        order = db.get(Order, order_id)
        if not order or order.user_id != user.id:
            return {"error": "Order not found"}
        advance_status(db, order)
        if order.status not in {"PLACED", "ACCEPTED", "CONFIRMED", "PREPARING"}:
            return {"error": "Order can no longer be cancelled"}
        order.status = "CANCELLED"
        db.add(OrderEvent(id=str(uuid.uuid4()), order_id=order.id, status="CANCELLED"))
        db.commit()
        return {"order_id": order.id, "status": "CANCELLED"}
    finally:
        db.close()


mcp_app = mcp.streamable_http_app()


if __name__ == "__main__":
    mcp.run(transport="streamable-http")
