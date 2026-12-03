"""Build the optional Streamlit analytics from the canteen and café archives.

The web app computes its own report in ``src/manager-data.js`` from the same
CSV files. This module is kept for the optional Streamlit dashboard.
"""
import csv
from collections import Counter, defaultdict
from datetime import date, timedelta
from pathlib import Path
from statistics import mean, median
from math import floor, sqrt

ROOT = Path(__file__).resolve().parents[1]
START = 600
END = 930
STEP = 5
WINDOW = 15
CANTEEN = {
    "id": "canteen",
    "name": "Столовая 1 корпуса",
    "file": "cafeteria_transactions",
    "location": None,
    "mapping": None,
}
POINTS = [
    CANTEEN,
    {
        "id": "entrance",
        "name": "Буфет 5 корпуса",
        "csvName": "Кафе у входа",
        "file": "adjacent_cafes_transactions",
        "location": "Кафе у входа",
        "mapping": "menu_mapping",
    },
    {
        "id": "coffee",
        "name": "Столовая 25 корпуса",
        "csvName": "Кофейня в корпусе Б",
        "file": "adjacent_cafes_transactions",
        "location": "Кофейня в корпусе Б",
        "mapping": "menu_mapping",
    },
    {
        "id": "buffet2",
        "name": "Буфет 2 корпуса",
        "csvName": "Буфет корпуса № 2",
        "file": "buffet_building_2_transactions",
        "location": None,
        "mapping": "buffet_building_2_menu_mapping",
    },
    {
        "id": "buffet3",
        "name": "Буфет 3 корпуса",
        "csvName": "Буфет корпуса № 3",
        "file": "buffet_building_3_transactions",
        "location": None,
        "mapping": "buffet_building_3_menu_mapping",
    },
    {
        "id": "rostics",
        "name": "Rostic’s",
        "file": "rostics_transactions",
        "location": None,
        "mapping": None,
    },
    {
        "id": "khlebnitsa",
        "name": "Хлебница",
        "file": "khlebnitsa_transactions",
        "location": None,
        "mapping": None,
    },
    {
        "id": "doner",
        "name": "Донер",
        "file": "doner_transactions",
        "location": None,
        "mapping": None,
    },
]
WEEK = ["Пн", "Вт", "Ср", "Чт", "Пт"]


def rows(folder, name):
    with (folder / (name + ".csv")).open(encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream))


def minute_of(stamp):
    return int(stamp[11:13]) * 60 + int(stamp[14:16])


def clock(minute):
    return f"{minute // 60:02d}:{minute % 60:02d}"


def window_count(times, minute):
    if not times or minute < times[0] or minute > times[-1]:
        return None
    return sum(1 for value in times if minute - WINDOW < value <= minute)


def limits(values):
    ordered = sorted(value for value in values if value is not None)
    if not ordered:
        return 0, 1
    low = ordered[floor(len(ordered) * 0.4)]
    return low, max(low + 1, ordered[floor(len(ordered) * 0.8)])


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
    for point in POINTS:
        for row in rows(folder, point["file"]):
            if point["location"] and row.get("location") != point["location"]:
                continue
            day, _ = row["datetime"].split()
            minute = minute_of(row["datetime"])
            key = row["receipt_id"]
            bucket = receipts[point["id"], day]
            bucket[key] = min(minute, bucket.get(key, minute))
            slot = minute // 15
            quantity = int(row["quantity"])
            portions[point["id"], day, slot, row["dish"]] += quantity
            dish_revenue[point["id"], row["dish"]] += quantity * float(row["unit_price_rub"])

    times = {key: sorted(ids.values()) for key, ids in receipts.items()}
    days = sorted(day for point, day in receipts if point == CANTEEN["id"])
    hours = list(range(10, 16))
    flows = {}

    def flow(point_id, day, minute):
        key = point_id, day, minute
        if key not in flows:
            flows[key] = window_count(times.get((point_id, day)), minute)
        return flows[key]

    point_limits = {}
    for point in POINTS:
        values = [
            flow(point["id"], day, minute)
            for day in days
            for minute in range(START, END + 1, STEP)
        ]
        point_limits[point["id"]] = limits(values)
    canteen_high = point_limits[CANTEEN["id"]][1]

    def heat(point_id, sample_days):
        matrix = []
        for weekday in range(5):
            sample = [day for day in sample_days if date.fromisoformat(day).weekday() == weekday]
            row = []
            for hour in hours:
                values = [
                    flow(point_id, day, minute)
                    for day in sample
                    for minute in (hour * 60 + 15, hour * 60 + 30, hour * 60 + 45, hour * 60 + 60)
                    if minute <= END
                ]
                values = [value for value in values if value is not None]
                row.append(round(mean(values), 1) if values else None)
            matrix.append(row)
        return matrix

    waste_by_day = Counter()
    for row in rows(folder, "cafeteria_production"):
        waste_by_day[row["date"]] += int(row["written_off_portions"])
    next_monday = date.fromisoformat(days[-1])
    next_monday += timedelta(days=7 - next_monday.weekday())

    result = {
        "period": [days[0], days[-1]],
        "hours": hours,
        "threshold": canteen_high,
        "canteen": {
            "id": CANTEEN["id"],
            "name": CANTEEN["name"],
            "low": point_limits[CANTEEN["id"]][0],
            "high": canteen_high,
        },
        "points": {},
    }

    for point in POINTS[1:]:
        point_id = point["id"]
        common = sorted(day for day in days if (point_id, day) in times)
        if not common:
            continue
        cafe_low, cafe_high = point_limits[point_id]
        metrics = {
            "id": point_id,
            "name": point["name"],
            "csvName": point.get("csvName"),
            "heat": {
                CANTEEN["name"]: heat(CANTEEN["id"], common),
                point["name"]: heat(point_id, common),
            },
            "lags": [],
            "medianLag": None,
            "samples": [0, 0],
            "limit": cafe_high,
            "low": cafe_low,
            "dishes": [],
            "rules": [],
        }
        result["points"][point_id] = metrics

        for day in common:
            profile_minutes = [
                minute
                for minute in range(START, END + 1, STEP)
                if flow(CANTEEN["id"], day, minute) is not None
                and flow(point_id, day, minute) is not None
            ]
            if len(profile_minutes) < 2:
                continue
            canteen_profile = [flow(CANTEEN["id"], day, minute) for minute in profile_minutes]
            cafe_profile = [flow(point_id, day, minute) for minute in profile_minutes]
            canteen_peak = peak(canteen_profile)
            cafe_peak = peak(cafe_profile)
            if not canteen_peak or not cafe_peak:
                continue
            metrics["lags"].append({
                "date": day,
                "canteen": clock(profile_minutes[canteen_peak[0]]),
                "cafe": clock(profile_minutes[cafe_peak[1]]),
                "lag": profile_minutes[cafe_peak[1]] - profile_minutes[canteen_peak[0]],
            })
        if metrics["lags"]:
            metrics["medianLag"] = median(row["lag"] for row in metrics["lags"])

        active = [
            (day, slot)
            for day in common
            for slot in range(96)
            if slot * 15 + 15 <= END
            and flow(CANTEEN["id"], day, slot * 15 + 15) is not None
        ]
        high = [
            (day, slot)
            for day, slot in active
            if flow(CANTEEN["id"], day, slot * 15 + 15) >= canteen_high
        ]
        other = [
            (day, slot)
            for day, slot in active
            if flow(CANTEEN["id"], day, slot * 15 + 15) < canteen_high
        ]
        metrics["samples"] = [len(high), len(other)]

        pairs = rows(folder, point["mapping"]) if point["mapping"] else []
        for pair in pairs:
            dish = pair["cafe_dish"]

            def average(intervals):
                if not intervals:
                    return None
                return mean(portions[point_id, day, slot, dish] for day, slot in intervals)

            a, b = average(high), average(other)
            metrics["dishes"].append({
                "source": pair["cafeteria_dish"],
                "dish": dish,
                "r": pearson(
                    [flow(CANTEEN["id"], day, slot * 15 + 15) for day, slot in active],
                    [portions[point_id, day, slot, dish] for day, slot in active],
                ),
                "high": a,
                "other": b,
                "delta": a - b if None not in (a, b) else None,
            })
        metrics["dishes"].sort(
            key=lambda row: -(row["delta"] if row["delta"] is not None else -float("inf"))
        )

        for weekday, name in enumerate(WEEK):
            sample = [day for day in common if date.fromisoformat(day).weekday() == weekday]
            waste_sample = [
                value
                for day, value in waste_by_day.items()
                if date.fromisoformat(day).weekday() == weekday
            ]
            row = {
                "date": str(next_monday + timedelta(days=weekday)),
                "weekday": name,
                "waste": round(mean(waste_sample), 1) if waste_sample else None,
                "transfers": 0,
                "revenue": 0,
            }
            candidates = []
            for slot in range(96):
                minute = slot * 15 + 15
                if minute > END:
                    continue
                demand_values = [
                    flow(CANTEEN["id"], day, minute) for day in sample
                ]
                if not sample or any(value is None for value in demand_values):
                    continue
                demand = mean(demand_values)
                if demand < canteen_high:
                    continue
                cafe_values = [
                    flow(point_id, day, minute) for day in sample
                ]
                cafe_values = [value for value in cafe_values if value is not None]
                cafe_flow = mean(cafe_values) if cafe_values else 0
                transfers = floor(min(demand * 0.20, cafe_high - cafe_flow))
                if transfers < 1 or not pairs:
                    continue
                dish = max(
                    (pair["cafe_dish"] for pair in pairs),
                    key=lambda dish_name: mean(
                        portions[point_id, day, slot, dish_name] for day in sample
                    ),
                )
                if not any(portions[point_id, day, slot, dish] for day in sample):
                    continue
                sold = sum(
                    quantity
                    for (venue, _, _, dish_name), quantity in portions.items()
                    if venue == point_id and dish_name == dish
                )
                price = dish_revenue[point_id, dish] / sold if sold else 0
                candidates.append((
                    transfers,
                    demand,
                    -slot,
                    dish,
                    round(price * transfers),
                ))
            if candidates:
                transfers, _, negative_slot, dish, revenue = max(candidates)
                row.update(
                    window=f"{clock(-negative_slot * 15)}–{clock(-negative_slot * 15 + 15)}",
                    dish=dish,
                    transfers=transfers,
                    revenue=revenue,
                )
            metrics["rules"].append(row)

    return result
