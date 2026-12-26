
import json
from pathlib import Path

from sqlalchemy import delete, inspect
from sqlalchemy.exc import IntegrityError

from backend.database import engine, SessionLocal
from backend.models import Base, Restaurant, Dish, SampleIntent

# Correct dataset folder path (resolved from repo root)
DATASET_PATH = (
    Path(__file__).resolve().parent.parent
    / "data"
    / "raw"
    / "1797832421911-twiggy_genie_v1"
    / "twiggy_genie_v1"
)


def load_json(filename):
    file_path = DATASET_PATH / filename

    with open(file_path, "r", encoding="utf-8") as file:
        return json.load(file)


def seed_if_empty():
    """Populate restaurants, dishes, and sample intents if the tables are empty.

    Never deletes or overwrites existing rows.
    """
    inspector = inspect(engine)
    has_restaurants = inspector.has_table(Restaurant.__tablename__)
    has_dishes = inspector.has_table(Dish.__tablename__)
    has_intents = inspector.has_table(SampleIntent.__tablename__)
    if not (has_restaurants and has_dishes):
        print("Skipping auto-seed: restaurants/dishes tables do not exist yet.")
        return {"seeded": False, "restaurants": 0, "dishes": 0, "intents": 0}

    db = SessionLocal()
    try:
        restaurant_count = db.query(Restaurant).count()
        dish_count = db.query(Dish).count()
        intent_count = db.query(SampleIntent).count() if has_intents else -1

        need_catalog = restaurant_count == 0 and dish_count == 0
        need_intents = has_intents and intent_count == 0

        if not need_catalog and not need_intents:
            return {"seeded": False, "restaurants": 0, "dishes": 0, "intents": 0}

        inserted_restaurants = 0
        inserted_dishes = 0
        inserted_intents = 0

        if need_catalog:
            restaurants = load_json("restaurants.json")
            dishes = load_json("dishes.json")
            db.add_all(Restaurant(**item) for item in restaurants)
            db.flush()
            db.add_all(Dish(**item) for item in dishes)
            inserted_restaurants = len(restaurants)
            inserted_dishes = len(dishes)

        if need_intents:
            intents = load_json("intents.json")
            db.add_all(SampleIntent(**item) for item in intents)
            inserted_intents = len(intents)

        db.commit()
        print(
            f"Auto-seed complete: {inserted_restaurants} restaurants, "
            f"{inserted_dishes} dishes, {inserted_intents} sample intents."
        )
        return {
            "seeded": True,
            "restaurants": inserted_restaurants,
            "dishes": inserted_dishes,
            "intents": inserted_intents,
        }
    except IntegrityError:
        db.rollback()
        print("Auto-seed skipped due to concurrent seed.")
        return {"seeded": False, "restaurants": 0, "dishes": 0, "intents": 0}
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def import_data():
    print("Starting Twiggy Genie database import...")

    # Create database tables
    Base.metadata.create_all(bind=engine)
    print("Database tables created.")

    # Load dataset
    restaurants = load_json("restaurants.json")
    dishes = load_json("dishes.json")
    intents = load_json("intents.json")

    print("Restaurants:", len(restaurants))
    print("Dishes:", len(dishes))
    print("Sample intents:", len(intents))

    db = SessionLocal()

    try:
        # Clear existing records before importing
        db.execute(delete(Dish))
        db.execute(delete(SampleIntent))
        db.execute(delete(Restaurant))

        # Import restaurants first
        for item in restaurants:
            db.add(Restaurant(**item))

        db.flush()

        # Import dishes
        for item in dishes:
            db.add(Dish(**item))

        # Import sample intents
        for item in intents:
            db.add(SampleIntent(**item))

        db.commit()

        print("\nIMPORT SUCCESSFUL!")
        print("Restaurants imported:", len(restaurants))
        print("Dishes imported:", len(dishes))
        print("Intents imported:", len(intents))

    except Exception as error:
        db.rollback()
        print("\nIMPORT FAILED!")
        print("Error:", error)
        raise

    finally:
        db.close()


if __name__ == "__main__":
    import_data()

