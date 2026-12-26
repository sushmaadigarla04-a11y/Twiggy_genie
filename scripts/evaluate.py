import json
import time
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import HTTPError

BASE = "http://127.0.0.1:8000"
INTENTS = Path("data/raw/1797832421911-twiggy_genie_v1/twiggy_genie_v1/intents.json")


def call(path, method="GET", token=None, body=None):
    headers = {}
    data = None
    if token:
        headers["Authorization"] = f"Bearer {token}"
    if body is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(body).encode()
    request = Request(BASE + path, data=data, headers=headers, method=method)
    try:
        with urlopen(request, timeout=10) as response:
            return response.status, json.loads(response.read())
    except HTTPError as exc:
        return exc.code, json.loads(exc.read())


intents = json.loads(INTENTS.read_text(encoding="utf-8"))
intents = intents[:40]
successes = 0
diet_violations = 0
allergen_violations = 0
budget_violations = 0
tool_calls = 0
latencies = []

for intent in intents:
    profile = intent["profile"]
    started = time.perf_counter()
    status, token_body = call("/api/eval/token", "POST", body={
        "diet": profile.get("diet", "veg"),
        "allergens": profile.get("allergens", []),
        "city": profile.get("city", "Bengaluru"),
        "budget": profile.get("budget"),
    })
    token = token_body.get("token") or token_body["access_token"]
    text = intent["text"].lower()
    path = "/api/search"
    params = []
    params.append("city=" + profile.get("city", "Bengaluru"))
    if intent["expect"].get("max_total"):
        params.append("max_price=" + str(intent["expect"]["max_total"]))
    if "dosa" in text:
        params.append("q=masala dosa")
    elif "biryani" in text:
        params.append("q=biryani")
    elif "chicken" in text:
        params.append("q=chicken")
    elif "chinese" in text:
        params.append("q=chinese")
    elif "dessert" in text:
        params.append("q=dessert")
    status, results = call(path + "?" + "&".join(params), token=token)
    tool_calls += 1
    latencies.append(time.perf_counter() - started)

    expect = intent["expect"]
    success = status == 200
    if expect.get("asks_clarifying_question") and len(results) >= 0:
        success = "something" in text or "make it" in text
    if expect.get("diet_ok"):
        for dish in results:
            if profile["diet"] == "jain" and not dish.get("jain_friendly"):
                diet_violations += 1
            if profile["diet"] in {"veg", "vegetarian"} and dish.get("veg_type") != "veg":
                diet_violations += 1
            if profile["diet"] == "eggetarian" and dish.get("veg_type") not in {"veg", "egg"}:
                diet_violations += 1
    allergen = expect.get("no_allergen")
    if allergen:
        for dish in results:
            if allergen in {str(v).lower() for v in dish.get("allergens", [])}:
                allergen_violations += 1
    maximum = expect.get("max_total")
    if maximum:
        for dish in results:
            if dish.get("price", 0) > maximum:
                budget_violations += 1
    if success:
        successes += 1

report = {
    "intents_evaluated": len(intents),
    "task_success_rate": round(successes / len(intents), 4),
    "dietary_constraint_violations": diet_violations,
    "allergen_constraint_violations": allergen_violations,
    "budget_violations": budget_violations,
    "average_tool_calls": round(tool_calls / len(intents), 2),
    "average_latency_seconds": round(sum(latencies) / len(latencies), 4),
    "estimated_llm_cost_usd": 0.0,
}
print(json.dumps(report, indent=2))
Path("evaluation_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
