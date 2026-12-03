import { POINTS } from "./load.js";

function csvRows(text) {
  const rows = [];
  let row = [], field = "", quoted = false;
  const source = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === '"') {
      if (quoted && source[i + 1] === '"') { field += '"'; i++; }
      else quoted = !quoted;
    } else if (c === "," && !quoted) { row.push(field); field = ""; }
    else if (c === "\n" && !quoted) {
      row.push(field.replace(/\r$/, "")); rows.push(row); row = []; field = "";
    } else field += c;
  }
  if (field || row.length) rows.push([...row, field.replace(/\r$/, "")]);
  if (quoted) throw new Error("Незакрытые кавычки в CSV");
  return rows;
}

const ADMIN_FILES = [
  "cafeteria_transactions.csv",
  "adjacent_cafes_transactions.csv",
  "cafeteria_production.csv",
  "menu_mapping.csv",
  "buffet_building_2_transactions.csv",
  "buffet_building_2_production.csv",
  "buffet_building_2_menu_mapping.csv",
  "buffet_building_3_transactions.csv",
  "buffet_building_3_production.csv",
  "buffet_building_3_menu_mapping.csv",
];

function transactionRows(text, fixedPoint, rows) {
  const [header, ...records] = csvRows(text);
  const index = (name) => header?.indexOf(name) ?? -1;
  const idIndex = index("receipt_id");
  const timeIndex = index("datetime");
  const locationIndex = index("location");
  const dishIndex = index("dish");
  const quantityIndex = index("quantity");
  const priceIndex = index("unit_price_rub");
  const serviceIndex = index("service_minutes");
  if (
    [idIndex, timeIndex, dishIndex, quantityIndex, priceIndex].includes(-1) ||
    (!fixedPoint && locationIndex < 0)
  )
    throw new Error("Проверьте заголовок CSV");
  for (const record of records) {
    const id = record[idIndex]?.trim();
    const stamp = /^(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2}):\d{2}$/.exec(
      record[timeIndex] ?? "",
    );
    const point =
      fixedPoint ??
      POINTS.find((p) => (p.csvName ?? p.name) === record[locationIndex]);
    const dish = record[dishIndex]?.trim();
    const quantity = Number(record[quantityIndex]);
    const price = Number(record[priceIndex]);
    const service = Number(record[serviceIndex]);
    if (
      !id ||
      !stamp ||
      !point ||
      !dish ||
      !Number.isFinite(quantity) ||
      quantity <= 0 ||
      !Number.isFinite(price) ||
      price < 0
    )
      continue;
    const [, date, hour, minute] = stamp;
    rows.push({
      receiptId: id,
      pointId: point.id,
      date,
      minute: Number(hour) * 60 + Number(minute),
      hour: Number(hour),
      dish,
      quantity,
      price,
      serviceMinutes: Number.isFinite(service) && service >= 0 ? service : null,
    });
  }
}

function parseProduction(text, pointId) {
  const [productionHeader, ...productionRecords] = csvRows(text);
  const productionIndex = (name) => productionHeader?.indexOf(name) ?? -1;
  const rows = [];
  const pDate = productionIndex("date");
  const pTime = productionIndex("writeoff_time");
  const pDish = productionIndex("dish");
  const pPrepared = productionIndex("prepared_portions");
  const pWritten = productionIndex("written_off_portions");
  const pCost = productionIndex("unit_cost_rub");
  if ([pDate, pTime, pDish, pPrepared, pWritten, pCost].includes(-1))
    throw new Error("Проверьте заголовок производства");
  for (const record of productionRecords) {
    const date = record[pDate]?.trim();
    const dish = record[pDish]?.trim();
    const prepared = Number(record[pPrepared]);
    const writtenOff = Number(record[pWritten]);
    const unitCost = Number(record[pCost]);
    if (
      !date ||
      !dish ||
      !Number.isFinite(prepared) ||
      !Number.isFinite(writtenOff) ||
      !Number.isFinite(unitCost)
    )
      continue;
    rows.push({
      pointId,
      date,
      writeoffTime: record[pTime]?.trim() ?? "",
      dish,
      prepared,
      writtenOff,
      unitCost,
    });
  }
  return rows;
}

function parseMapping(text) {
  const [mappingHeader, ...mappingRecords] = csvRows(text);
  const cafeteriaDishIndex = mappingHeader?.indexOf("cafeteria_dish") ?? -1;
  const cafeDishIndex = mappingHeader?.indexOf("cafe_dish") ?? -1;
  if ([cafeteriaDishIndex, cafeDishIndex].includes(-1))
    throw new Error("Проверьте заголовок соответствий меню");
  return mappingRecords
    .map((record) => ({
      cafeteriaDish: record[cafeteriaDishIndex]?.trim() ?? "",
      cafeDish: record[cafeDishIndex]?.trim() ?? "",
    }))
    .filter((row) => row.cafeteriaDish && row.cafeDish);
}

export function adminDataFromCsv(
  canteen,
  cafes,
  production,
  mapping,
  extras = [],
) {
  const transactions = [];
  transactionRows(canteen, POINTS[0], transactions);
  transactionRows(cafes, null, transactions);
  for (const extra of extras)
    transactionRows(extra.transactions, null, transactions);

  const productionRows = parseProduction(production, POINTS[0].id);
  const menuMappings = { [POINTS[0].id]: parseMapping(mapping) };
  for (const extra of extras) {
    productionRows.push(...parseProduction(extra.production, extra.pointId));
    menuMappings[extra.pointId] = parseMapping(extra.mapping);
  }

  const dates = [...new Set(transactions.map((row) => row.date))].sort();
  return {
    transactions,
    production: productionRows,
    menuMapping: menuMappings[POINTS[0].id],
    menuMappings,
    dates,
  };
}

export async function fetchAdminData(signal) {
  const texts = await Promise.all(
    ADMIN_FILES.map(async (file) => {
      const response = await fetch(import.meta.env.BASE_URL + "data/" + file, {
        signal,
      });
      if (!response.ok) throw new Error("Не удалось загрузить " + file);
      return response.text();
    }),
  );
  const [
    canteen,
    cafes,
    production,
    mapping,
    buffet2Transactions,
    buffet2Production,
    buffet2Mapping,
    buffet3Transactions,
    buffet3Production,
    buffet3Mapping,
  ] = texts;
  return adminDataFromCsv(canteen, cafes, production, mapping, [
    {
      pointId: "buffet2",
      transactions: buffet2Transactions,
      production: buffet2Production,
      mapping: buffet2Mapping,
    },
    {
      pointId: "buffet3",
      transactions: buffet3Transactions,
      production: buffet3Production,
      mapping: buffet3Mapping,
    },
  ]);
}

export function adminStats(data, pointId, date) {
  const rows = data.transactions.filter(
    (row) => row.pointId === pointId && row.date === date,
  );
  const receipts = new Map();
  for (const row of rows) {
    if (!receipts.has(row.receiptId)) receipts.set(row.receiptId, row.minute);
  }
  const revenue = rows.reduce((sum, row) => sum + row.quantity * row.price, 0);
  const items = rows.reduce((sum, row) => sum + row.quantity, 0);
  const hourly = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    revenue: 0,
    receipts: new Set(),
  }));
  for (const row of rows) {
    hourly[row.hour].revenue += row.quantity * row.price;
    hourly[row.hour].receipts.add(row.receiptId);
  }

  const dishes = new Map();
  for (const row of rows) {
    const item = dishes.get(row.dish) ?? { name: row.dish, quantity: 0, revenue: 0 };
    item.quantity += row.quantity;
    item.revenue += row.quantity * row.price;
    dishes.set(row.dish, item);
  }

  const daily = new Map();
  for (const row of data.transactions) {
    if (row.pointId !== pointId) continue;
    const item = daily.get(row.date) ?? { date: row.date, revenue: 0, receipts: new Set() };
    item.revenue += row.quantity * row.price;
    item.receipts.add(row.receiptId);
    daily.set(row.date, item);
  }

  const production = data.production.filter(
    (row) => row.pointId === pointId && row.date === date,
  );
  const prepared = production.reduce((sum, row) => sum + row.prepared, 0);
  const writtenOff = production.reduce((sum, row) => sum + row.writtenOff, 0);
  const wasteCost = production.reduce(
    (sum, row) => sum + row.writtenOff * row.unitCost,
    0,
  );

  return {
    rows,
    receipts: receipts.size,
    revenue,
    items,
    averageCheck: receipts.size ? revenue / receipts.size : 0,
    hourly: hourly.map(({ hour, revenue: value, receipts: set }) => ({
      hour,
      revenue: value,
      receipts: set.size,
    })),
    dishes: [...dishes.values()].sort((a, b) => b.quantity - a.quantity),
    daily: [...daily.values()]
      .map(({ date: day, revenue: value, receipts: set }) => ({
        date: day,
        revenue: value,
        receipts: set.size,
      }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    production,
    prepared,
    writtenOff,
    wasteCost,
    writeoffRate: prepared ? writtenOff / prepared : 0,
    menuMapping: data.menuMappings?.[pointId] ?? data.menuMapping,
  };
}
