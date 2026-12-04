import { csvRows } from "./load.js";

// Умная распродажа остатков: сравниваем, сколько приготовили, как быстро блюдо
// продаётся и сколько времени осталось до списания. Скидку получают только те
// блюда, которые иначе уйдут в списание.

const SOURCES = [
  {
    pointId: "canteen",
    production: "cafeteria_production.csv",
    transactions: "cafeteria_transactions.csv",
  },
  {
    pointId: "entrance",
    production: "buffet_building_5_production_estimate.csv",
    transactions: "adjacent_cafes_transactions.csv",
    location: "Кафе у входа",
  },
  {
    pointId: "coffee",
    production: "cafeteria_building_25_production_estimate.csv",
    transactions: "adjacent_cafes_transactions.csv",
    location: "Кофейня в корпусе Б",
  },
  {
    pointId: "buffet2",
    production: "buffet_building_2_production.csv",
    transactions: "buffet_building_2_transactions.csv",
  },
  {
    pointId: "buffet3",
    production: "buffet_building_3_production.csv",
    transactions: "buffet_building_3_transactions.csv",
  },
  {
    pointId: "rostics",
    production: "rostics_production.csv",
    transactions: "rostics_transactions.csv",
  },
  {
    pointId: "khlebnitsa",
    production: "khlebnitsa_production.csv",
    transactions: "khlebnitsa_transactions.csv",
  },
  {
    pointId: "doner",
    production: "doner_production.csv",
    transactions: "doner_transactions.csv",
  },
];

const DEFAULT_CLOSING = 15 * 60;
const SALE_START = 13 * 60 + 30;
const LEAD_MINUTES = 180;
const VELOCITY_WINDOW = 60;
const MIN_SURPLUS = 2;
const MIN_SHARE = 0.2;

function minuteOfDay(value) {
  const match = /^(\d{1,2}):(\d{2})/.exec(value?.trim() ?? "");
  if (!match) return null;
  const minute = Number(match[1]) * 60 + Number(match[2]);
  return minute >= 0 && minute < 24 * 60 ? minute : null;
}

function saleStamp(value) {
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})/.exec(value?.trim() ?? "");
  if (!match) return null;
  return { day: match[1], minute: Number(match[2]) * 60 + Number(match[3]) };
}

function readProduction(text, pointId, data) {
  const [header, ...rows] = csvRows(text);
  const index = (name) => header?.indexOf(name) ?? -1;
  const dateIndex = index("date");
  const timeIndex = index("writeoff_time");
  const dishIndex = index("dish");
  const preparedIndex = index("prepared_portions");
  if ([dateIndex, dishIndex, preparedIndex].includes(-1)) return;

  for (const row of rows) {
    const day = row[dateIndex]?.trim();
    const dish = row[dishIndex]?.trim();
    const prepared = Number(row[preparedIndex]);
    if (!day || !dish || !Number.isSafeInteger(prepared) || prepared <= 0) continue;
    const dishes = (data.points[pointId].days[day] ??= { dishes: {} }).dishes;
    const entry = (dishes[dish] ??= {
      prepared: 0,
      closing: DEFAULT_CLOSING,
      sales: [],
    });
    entry.prepared = prepared;
    entry.closing = minuteOfDay(row[timeIndex]) ?? entry.closing;
  }
}

function readSales(text, pointId, data, location) {
  const [header, ...rows] = csvRows(text);
  const index = (name) => header?.indexOf(name) ?? -1;
  const timeIndex = index("datetime");
  const dishIndex = index("dish");
  const quantityIndex = index("quantity");
  const priceIndex = index("unit_price_rub");
  const locationIndex = index("location");
  if ([timeIndex, dishIndex, quantityIndex].includes(-1)) return;

  for (const row of rows) {
    if (location && row[locationIndex]?.trim() !== location) continue;
    const stamp = saleStamp(row[timeIndex]);
    const dish = row[dishIndex]?.trim();
    const quantity = Number(row[quantityIndex]);
    if (!stamp || !dish || !Number.isSafeInteger(quantity) || quantity <= 0) continue;
    const entry = data.points[pointId].days[stamp.day]?.dishes[dish];
    if (!entry) continue;
    const rawPrice = row[priceIndex]?.trim();
    const price = Number(rawPrice);
    entry.sales.push({
      minute: stamp.minute,
      quantity,
      price: rawPrice && Number.isFinite(price) && price >= 0 ? price : null,
    });
  }
}

export function buildSaleData(sources) {
  const data = { points: {} };
  for (const { pointId, production, transactions, location } of sources) {
    data.points[pointId] = { days: {} };
    if (production) readProduction(production, pointId, data);
    if (transactions) readSales(transactions, pointId, data, location);
  }
  for (const { days } of Object.values(data.points)) {
    for (const { dishes } of Object.values(days)) {
      for (const entry of Object.values(dishes)) {
        entry.sales.sort((a, b) => a.minute - b.minute);
      }
    }
  }
  return data;
}

export async function fetchSaleData(signal) {
  const files = [
    ...new Set(SOURCES.flatMap(({ production, transactions }) => [production, transactions])),
  ];
  const baseUrl = import.meta.env?.BASE_URL ?? "/";
  const texts = await Promise.all(
    files.map(async (file) => {
      const response = await fetch(baseUrl + "data/" + file, { signal });
      if (!response.ok) throw new Error("Не удалось загрузить " + file);
      return response.text();
    }),
  );
  const byFile = Object.fromEntries(files.map((file, index) => [file, texts[index]]));
  return buildSaleData(
    SOURCES.map(({ pointId, production, transactions, location }) => ({
      pointId,
      production: byFile[production],
      transactions: byFile[transactions],
      location,
    })),
  );
}

export function salePrice(price, discount) {
  return Math.max(1, Math.round(price * (1 - discount / 100)));
}

export function discountFor(share, minutesLeft) {
  if (minutesLeft <= 30 || share >= 0.55) return 40;
  if (minutesLeft <= 60 || share >= 0.35) return 30;
  return 20;
}

export function saleOffers(data, pointId, day, minute) {
  const dishes = data?.points?.[pointId]?.days?.[day]?.dishes;
  // До конца обеденного потока не сбрасываем цены: блюда ещё могут разобрать.
  if (!dishes || minute < SALE_START) return [];
  const offers = [];
  for (const [dish, entry] of Object.entries(dishes)) {
    const closing = entry.closing ?? DEFAULT_CLOSING;
    const minutesLeft = closing - minute;
    if (minutesLeft <= 0 || minutesLeft > LEAD_MINUTES) continue;
    if (!(entry.prepared > 0) || !entry.sales.length) continue;

    let sold = 0;
    let recent = 0;
    for (const sale of entry.sales) {
      if (sale.minute > minute) break;
      sold += sale.quantity;
      if (sale.minute > minute - VELOCITY_WINDOW) recent += sale.quantity;
    }
    const remaining = entry.prepared - sold;
    if (remaining < MIN_SURPLUS) continue;

    // Нет данных о продажах — не считаем, что блюдо разберут.
    const projected = (recent / VELOCITY_WINDOW) * minutesLeft;
    const surplus = remaining - projected;
    if (surplus < MIN_SURPLUS) continue;
    const share = surplus / remaining;
    if (share < MIN_SHARE) continue;

    offers.push({
      dish,
      discount: discountFor(share, minutesLeft),
      predictedWriteoff: Math.max(1, Math.round(surplus)),
      remaining,
      minutesLeft,
      closingMinute: closing,
    });
  }
  return offers.sort(
    (a, b) =>
      b.predictedWriteoff - a.predictedWriteoff ||
      a.dish.localeCompare(b.dish, "ru"),
  );
}
