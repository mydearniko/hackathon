"""Compare the canteen with the venues listed on the project map."""
import csv
import json
from collections import Counter, defaultdict
from datetime import date, timedelta
from pathlib import Path
from statistics import mean, median
from math import ceil, floor, sqrt

ROOT = Path(__file__).resolve().parents[1]
VENUES = {
    venue["id"]: venue
    for venue in json.loads((ROOT / "src/data/venues.json").read_text(encoding="utf-8"))
}
CANTEEN = "canteen"
TRANSACTION_FILES = {
    CANTEEN: "cafeteria_transactions",
    "entrance": "adjacent_cafes_transactions",
    "coffee": "adjacent_cafes_transactions",
    "buffet2": "buffet_building_2_transactions",
    "buffet3": "buffet_building_3_transactions",
}
MENU_MAPPINGS = {
    "entrance": "menu_mapping",
    "coffee": "menu_mapping",
    "buffet2": "buffet_building_2_menu_mapping",
    "buffet3": "buffet_building_3_menu_mapping",
}
WEEK = ["Пн", "Вт", "Ср", "Чт", "Пт"]


def rows(folder, name):
    with (folder / (name + ".csv")).open(encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream))


def clock(slot):
    return f"{slot // 4:02d}:{slot % 4 * 15:02d}"


def peak(profile):
    """First maximum and start of its contiguous shoulder (at least 80%)."""
    top = max(profile)
    if top == 0:
        return None
    apex = profile.index(top)
    start = apex
    while start and profile[start - 1] >= 0.8 * top:
        start -= 1
    return apex, start


def threshold(values):
    ordered = sorted(values)
    return max(1, ordered[ceil(len(ordered) * .8) - 1])


def pearson(xs, ys):
    if len(xs) < 2:
        return None
    mx, my = mean(xs), mean(ys)
    xx = sum((x - mx) ** 2 for x in xs)
    yy = sum((y - my) ** 2 for y in ys)
    if not xx or not yy:
        return None
    return sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / sqrt(xx * yy)


def build(folder=ROOT / "public/data"):
    receipts = defaultdict(dict)
    portions = Counter()
    dish_revenue = Counter()
    transactions = {}
    for venue, point in VENUES.items():
        file = TRANSACTION_FILES.get(venue, venue + "_transactions")
        if file not in transactions:
            transactions[file] = rows(folder, file)
        for row in transactions[file]:
            if file == "adjacent_cafes_transactions" and row["location"] != point["csvName"]:
                continue
            day, time = row["datetime"].split()
            slot = int(time[:2]) * 4 + int(time[3:5]) // 15
            bucket = receipts[venue, day]
            key = row["receipt_id"]
            bucket[key] = min(slot, bucket.get(key, slot))
            qty = int(row["quantity"])
            portions[venue, day, slot, row["dish"]] += qty
            dish_revenue[venue, row["dish"]] += qty * float(row["unit_price_rub"])
    counts = {key: Counter(ids.values()) for key, ids in receipts.items()}
    available = {venue for venue, _ in counts}
    days = sorted(d for v, d in counts if v == CANTEEN)
    slots = sorted(s for c in counts.values() for s in c)
    hours = list(range(slots[0] // 4, slots[-1] // 4 + 1))
    grid = range(hours[0] * 4, (hours[-1] + 1) * 4)
    waste = Counter()
    for row in rows(folder, "cafeteria_production"):
        waste[row["date"]] += int(row["written_off_portions"])
    limit = threshold([counts[CANTEEN, d][s] for d in days for s in grid])
    next_monday = date.fromisoformat(days[-1])
    next_monday += timedelta(days=7 - next_monday.weekday())
    result = {"hours": hours, "period": [days[0], days[-1]], "threshold": limit,
              "reference": VENUES[CANTEEN]["name"], "venues": {}, "rules": []}
    candidates = defaultdict(list)
    for cafe in (venue for venue in VENUES if venue != CANTEEN and venue in available):
        common = [d for d in days if (cafe, d) in counts]
        if not common:
            continue
        cafe_limit = threshold([counts[cafe, d][s] for d in common for s in grid])
        metrics = {"name": VENUES[cafe]["name"], "synthetic": VENUES[cafe].get("synthetic", False),
                   "heat": {}, "lags": [], "dishes": [], "limit": cafe_limit}
        result["venues"][cafe] = metrics
        mapping = MENU_MAPPINGS.get(cafe)
        pairs = rows(folder, mapping) if mapping else []
        for venue in (CANTEEN, cafe):
            matrix = []
            for wd in range(5):
                sample = [d for d in common if date.fromisoformat(d).weekday() == wd]
                matrix.append([round(mean(sum(counts[venue, d][h * 4 + i] for i in range(4))
                                          for d in sample), 1) if sample else None for h in hours])
            metrics["heat"][VENUES[venue]["name"]] = matrix
        for d in common:
            apex = peak([counts[CANTEEN, d][s] for s in grid])[0]
            onset = peak([counts[cafe, d][s] for s in grid])[1]
            metrics["lags"].append({"date": d, "canteen": clock(grid[apex]), "cafe": clock(grid[onset]),
                                    "lag": 15 * (onset - apex)})
        metrics["medianLag"] = median(row["lag"] for row in metrics["lags"])
        # Compare concurrent intervals during observed canteen trading hours.
        active = [(d, s) for d in common for s in grid
                  if min(counts[CANTEEN, d]) <= s <= max(counts[CANTEEN, d])]
        high = [(d, s) for d, s in active if counts[CANTEEN, d][s] >= limit]
        other = [(d, s) for d, s in active if counts[CANTEEN, d][s] < limit]
        metrics["samples"] = [len(high), len(other)]
        for pair in pairs:
            dish = pair["cafe_dish"]
            def average(intervals):
                return mean(portions[cafe, d, s, dish] for d, s in intervals) if intervals else None
            a, b = average(high), average(other)
            metrics["dishes"].append({"source": pair["cafeteria_dish"], "dish": dish,
                                      "r": pearson([counts[CANTEEN, d][s] for d, s in active],
                                                   [portions[cafe, d, s, dish] for d, s in active]),
                                      "high": a, "other": b, "delta": a-b if None not in (a, b) else None})
        metrics["dishes"].sort(key=lambda row: -(row["delta"] if row["delta"] is not None else -float("inf")))
        if not pairs:
            continue
        for wd in range(5):
            sample = [d for d in common if date.fromisoformat(d).weekday() == wd]
            if not sample:
                continue
            for s in grid:
                demand = mean(counts[CANTEEN, d][s] for d in sample)
                cafe_flow = mean(counts[cafe, d][s] for d in sample)
                if demand < limit:
                    continue
                transfers = floor(min(demand * .20, cafe_limit - cafe_flow))
                if transfers < 1:
                    continue
                dish = max((p["cafe_dish"] for p in pairs),
                           key=lambda name: sum(portions[cafe, d, s, name] for d in sample))
                if not any(portions[cafe, d, s, dish] for d in sample):
                    continue
                sold = sum(q for (v, _, _, name), q in portions.items() if v == cafe and name == dish)
                price = dish_revenue[cafe, dish] / sold
                candidates[wd].append((transfers, demand, -s, cafe, dish, round(price * transfers), cafe_limit))
    for wd, name in enumerate(WEEK):
        sample = [v for d, v in waste.items() if date.fromisoformat(d).weekday() == wd]
        row = {"date": str(next_monday + timedelta(days=wd)), "weekday": name,
               "waste": round(mean(sample), 1) if sample else None, "transfers": 0, "revenue": 0}
        if candidates[wd]:
            n, _, negslot, cafe, dish, revenue, cap = max(candidates[wd])
            row.update(window=f"{clock(-negslot)}–{clock(-negslot+1)}", venue=VENUES[cafe]["name"], dish=dish,
                       transfers=n, revenue=revenue, cafeLimit=cap)
        result["rules"].append(row)
    return result


if __name__ == "__main__":
    path = ROOT / "src/data/manager-report.json"
    path.write_text(json.dumps(build(), ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")
