export const POINTS = [
  { id: "canteen", name: "Столовая", type: "Горячие обеды" },
  { id: "entrance", name: "Кафе у входа", type: "Кафе" },
  { id: "coffee", name: "Кофейня в корпусе Б", type: "Кофейня" },
];
export const STATUS = {
  free: "Свободно",
  moderate: "Умеренно",
  high: "Высокая загрузка",
  unknown: "Нет свежих данных",
};
export const START = 600;
export const END = 930;
export const STEP = 5;
export const MAX_AGE = 120_000;
export const clock = (minute) =>
  [Math.floor(minute / 60), minute % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
export const emptyRows = () =>
  POINTS.map((p) => ({ ...p, status: "unknown", count: null, updated: null }));

// The supplied files are UTF-8 CSV. Support escaped quotes and commas in dish names.
function csvRows(text) {
  const rows = [];
  let row = [],
    field = "",
    quoted = false;
  const source = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === '"') {
      if (quoted && source[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = !quoted;
    } else if (c === "," && !quoted) {
      row.push(field);
      field = "";
    } else if (c === "\n" && !quoted) {
      row.push(field.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field || row.length) rows.push([...row, field.replace(/\r$/, "")]);
  if (quoted) throw new Error("Незакрытые кавычки в CSV");
  return rows;
}

function readFile(text, cafeteria, days) {
  const [header, ...records] = csvRows(text);
  const idIndex = header?.indexOf("receipt_id"),
    timeIndex = header?.indexOf("datetime"),
    locIndex = header?.indexOf("location");
  if (idIndex < 0 || timeIndex < 0 || (!cafeteria && locIndex < 0))
    throw new Error("Проверьте заголовок CSV");
  for (const record of records) {
    const id = record[idIndex];
    const stamp = /^(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2}):\d{2}$/.exec(
      record[timeIndex],
    );
    const point = cafeteria
      ? POINTS[0]
      : POINTS.find((p) => p.name === record[locIndex]);
    if (!id || !stamp || !point) continue;
    const [, day, hour, minute] = stamp;
    const t = Number(hour) * 60 + Number(minute);
    const locations = (days[day] ??= {});
    const receipts = (locations[point.id] ??= new Map());
    receipts.set(id, Math.min(t, receipts.get(id) ?? t));
  }
}
function sample(times, minute) {
  if (!times?.length || minute < times[0] || minute > times.at(-1)) return null;
  let count = 0,
    latest = null;
  for (const t of times) {
    if (t > minute) break;
    latest = t;
    if (t > minute - 15) count++;
  }
  return { count, latest };
}
export function historyFromCsv(canteen, cafes) {
  const days = {};
  readFile(canteen, true, days);
  readFile(cafes, false, days);
  const values = Object.fromEntries(POINTS.map((p) => [p.id, []]));
  for (const points of Object.values(days)) {
    for (const [id, receipts] of Object.entries(points)) {
      const times = [...receipts.values()].sort((a, b) => a - b);
      points[id] = times;
      for (let t = START; t <= END; t += STEP) {
        const obs = sample(times, t);
        if (obs) values[id].push(obs.count);
      }
    }
  }
  const limits = {};
  for (const [id, counts] of Object.entries(values)) {
    counts.sort((a, b) => a - b);
    const low = counts[Math.floor(counts.length * 0.4)] ?? 0;
    limits[id] = {
      low,
      high: Math.max(low + 1, counts[Math.floor(counts.length * 0.8)] ?? 1),
    };
  }
  return { days, limits };
}
export function evaluate(history, day, minute) {
  return POINTS.map((point) => {
    const obs = sample(history?.days[day]?.[point.id], minute);
    if (!obs)
      return { ...point, status: "unknown", count: null, updated: null };
    const { low, high } = history.limits[point.id];
    const status =
      obs.count <= low ? "free" : obs.count >= high ? "high" : "moderate";
    return {
      ...point,
      status,
      count: obs.count,
      updated: clock(minute),
      lastReceipt: clock(obs.latest),
    };
  });
}
const observationTime = new Intl.DateTimeFormat("ru-RU", {
  timeZone: "Europe/Saratov",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

export function liveRows(payload, now = Date.now()) {
  const records = Array.isArray(payload?.points) ? payload.points : [];
  return emptyRows().map((p) => {
    const matches = records.filter((record) => record?.id === p.id);
    const r = matches[0];
    const stamp =
      typeof r?.observedAt === "string" &&
      /(?:Z|[+-]\d\d:\d\d)$/.test(r.observedAt)
        ? Date.parse(r.observedAt)
        : NaN;
    if (matches.length !== 1 || !Number.isFinite(stamp) || stamp > now) return p;
    const updated = observationTime.format(stamp);
    if (now - stamp > MAX_AGE || !["free", "moderate", "high"].includes(r.status)) {
      return { ...p, updated };
    }
    return {
      ...p,
      status: r.status,
      count:
        Number.isInteger(r.receipts15m) && r.receipts15m >= 0
          ? r.receipts15m
          : null,
      updated,
    };
  });
}
async function fetchTransactions(signal) {
  const files = [
    "cafeteria_transactions.csv",
    "adjacent_cafes_transactions.csv",
  ];
  return Promise.all(
    files.map(async (file) => {
      const response = await fetch(import.meta.env.BASE_URL + "data/" + file, {
        signal,
      });
      if (!response.ok) throw new Error("Не удалось загрузить CSV");
      return response.text();
    }),
  );
}
export async function fetchHistory(signal) {
  return historyFromCsv(...await fetchTransactions(signal));
}
export async function fetchMenus(signal) {
  const [canteen, cafes] = await fetchTransactions(signal);
  const menus = Object.fromEntries(POINTS.map(({ id }) => [id, new Map()]));
  for (const [text, fixedPoint] of [[canteen, POINTS[0]], [cafes, null]]) {
    const [header, ...records] = csvRows(text);
    const dishIndex = header.indexOf("dish");
    const priceIndex = header.indexOf("unit_price_rub");
    const locationIndex = header.indexOf("location");
    const timeIndex = header.indexOf("datetime");
    if ([dishIndex, priceIndex, timeIndex].includes(-1) || (!fixedPoint && locationIndex < 0))
      throw new Error("Проверьте заголовок CSV");

    for (const record of records) {
      const point = fixedPoint ?? POINTS.find(({ name }) => name === record[locationIndex]);
      const name = record[dishIndex]?.trim();
      const value = record[priceIndex]?.trim();
      const price = Number(value);
      const time = record[timeIndex];
      if (!point || !name || !value || !Number.isFinite(price) || price < 0 || !time)
        continue;
      const menu = menus[point.id];
      if (!menu.has(name) || time > menu.get(name).time) {
        menu.set(name, { name, price, time });
      }
    }
  }
  return Object.fromEntries(
    Object.entries(menus).map(([id, menu]) => [
      id,
      [...menu.values()].sort((a, b) => a.name.localeCompare(b.name, "ru")),
    ]),
  );
}
export function firstPeak(history, day) {
  for (let t = START; t <= END; t += STEP) {
    if (evaluate(history, day, t).every((p) => p.status === "high")) return t;
  }
  return null;
}

const ADMIN_FILES = [
  "cafeteria_transactions.csv",
  "adjacent_cafes_transactions.csv",
  "cafeteria_production.csv",
  "menu_mapping.csv",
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
    const point = fixedPoint ?? POINTS.find((p) => p.name === record[locationIndex]);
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

export function adminDataFromCsv(canteen, cafes, production, mapping) {
  const transactions = [];
  transactionRows(canteen, POINTS[0], transactions);
  transactionRows(cafes, null, transactions);

  const [productionHeader, ...productionRecords] = csvRows(production);
  const productionIndex = (name) => productionHeader?.indexOf(name) ?? -1;
  const productionRows = [];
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
    productionRows.push({
      date,
      writeoffTime: record[pTime]?.trim() ?? "",
      dish,
      prepared,
      writtenOff,
      unitCost,
    });
  }

  const [mappingHeader, ...mappingRecords] = csvRows(mapping);
  const cafeteriaDishIndex = mappingHeader?.indexOf("cafeteria_dish") ?? -1;
  const cafeDishIndex = mappingHeader?.indexOf("cafe_dish") ?? -1;
  if ([cafeteriaDishIndex, cafeDishIndex].includes(-1))
    throw new Error("Проверьте заголовок соответствий меню");
  const menuMapping = mappingRecords
    .map((record) => ({
      cafeteriaDish: record[cafeteriaDishIndex]?.trim() ?? "",
      cafeDish: record[cafeDishIndex]?.trim() ?? "",
    }))
    .filter((row) => row.cafeteriaDish && row.cafeDish);

  const dates = [...new Set(transactions.map((row) => row.date))].sort();
  return { transactions, production: productionRows, menuMapping, dates };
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
  return adminDataFromCsv(...texts);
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

  const production = pointId === "canteen"
    ? data.production.filter((row) => row.date === date)
    : [];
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
    menuMapping: data.menuMapping,
  };
}
