
import json
from pathlib import Path
import pandas as pd

DATASET_PATH = Path("data/raw/1797832421911-twiggy_genie_v1")

def main():
    if not DATASET_PATH.exists():
        print("Dataset folder not found!")
        print("Check the folder location.")
        return

    print("TWIGGY GENIE DATASET INSPECTION")
    print("=" * 45)

    for file_path in DATASET_PATH.rglob("*"):
        if not file_path.is_file():
            continue

        print(f"\nFILE: {file_path.name}")

        try:
            if file_path.suffix.lower() == ".json":
                with open(file_path, "r", encoding="utf-8") as f:
                    data = json.load(f)

                if isinstance(data, list):
                    print("Records:", len(data))
                    if data:
                        print("Fields:", list(data[0].keys()))
                        print("Sample:", json.dumps(
                            data[0], indent=2, ensure_ascii=False
                        )[:1500])
                else:
                    print("Top-level keys:", list(data.keys()))

            elif file_path.suffix.lower() == ".csv":
                df = pd.read_csv(file_path)
                print("Records:", len(df))
                print("Columns:", list(df.columns))
                print(df.head(3).to_string())

            elif file_path.suffix.lower() == ".md":
                print("README file found.")

        except Exception as error:
            print("Could not inspect file:", error)

    print("\nINSPECTION COMPLETED")

if __name__ == "__main__":
    main()
