
import json
from pathlib import Path

from sqlalchemy import delete

from backend.database import engine, SessionLocal
from backend.models import Base, Restaurant, Dish, SampleIntent

# Correct dataset folder path
DATASET_PATH = Path(
    "data/raw/1797832421911-twiggy_genie_v1/twiggy_genie_v1"
)


def load_json(filename):
    file_path = DATASET_PATH / filename

    with open(file_path, "r", encoding="utf-8") as file:
        return json.load(file)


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

