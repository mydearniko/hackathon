export const POINTS = [
  {
    id: "canteen",
    name: "Столовая 1 корпуса",
    type: "Столовая",
    hours: "Пн–Пт 09:00–15:00",
    address: "Политехническая, 77, корпус 1",
    features: "Горячие обеды, супы, гарниры",
  },
  {
    id: "entrance",
    name: "Буфет 5 корпуса",
    type: "Буфет",
    csvName: "Кафе у входа",
    hours: "Пн–Пт 10:30–15:00",
    address: "Политехническая, 77, корпус 5",
    features: "Выпечка, сэндвичи, напитки",
  },
  {
    id: "coffee",
    name: "Столовая 25 корпуса",
    type: "Столовая",
    csvName: "Кофейня в корпусе Б",
    hours: "Пн–Пт 09:00–15:00",
    address: "Политехническая, 77А, корпус 25",
    features: "Готовые блюда, салаты, выпечка",
  },
  {
    id: "buffet2",
    name: "Буфет 2 корпуса",
    type: "Буфет",
    csvName: "Буфет корпуса № 2",
    hours: "Пн–Пт 10:30–15:00",
    address: "Политехническая, 77, корпус 2",
    features: "Сэндвичи, супы, выпечка",
  },
  {
    id: "buffet3",
    name: "Буфет 3 корпуса",
    type: "Буфет",
    csvName: "Буфет корпуса № 3",
    hours: "Пн–Пт 10:30–15:00",
    address: "Политехническая, 77, корпус 3",
    features: "Роллы, салаты, выпечка",
  },
  {
    id: "rostics",
    name: "Rostic’s",
    type: "Ресторан",
    synthetic: true,
  },
  {
    id: "khlebnitsa",
    name: "Хлебница",
    type: "Пекарня",
    synthetic: true,
  },
  {
    id: "doner",
    name: "Донер",
    type: "Кафе",
    synthetic: true,
  },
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
const RECEIPT_WINDOW = 15;
const LUNCH_START = 12 * 60 + 40;
const LUNCH_END = 13 * 60 + 30;
export const MAX_AGE = 120_000;
export const clock = (minute) =>
  [Math.floor(minute / 60), minute % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
export const emptyRows = () =>
  POINTS.map((p) => ({ ...p, status: "unknown", count: null, updated: null }));

// The supplied files are UTF-8 CSV. Support escaped quotes and commas in dish names.
export function csvRows(text) {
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
      : POINTS.find((p) => (p.csvName ?? p.name) === record[locIndex]);
    if (!id || !stamp || !point) continue;
    const [, day, hour, minute] = stamp;
    const t = Number(hour) * 60 + Number(minute);
    const locations = (days[day] ??= {});
    const receipts = (locations[point.id] ??= new Map());
    receipts.set(id, Math.min(t, receipts.get(id) ?? t));
  }
}
function sample(times, minute, showCooldown = false) {
  if (!times?.length || minute < times[0]) return null;
  const last = times.at(-1);
  if (showCooldown ? minute >= last + RECEIPT_WINDOW : minute > last) return null;

  let count = 0,
    recent = 0,
    latest = null;
  for (const t of times) {
    if (t > minute) break;
    latest = t;
    if (t > minute - RECEIPT_WINDOW) count++;
    if (t > minute - STEP) recent++;
  }
  // Double the weight of the last five minutes and keep a steady flow on the 15-minute scale.
  return { count, latest, load: (count + recent) * 0.75 };
}
export function historyFromCsv(canteen, ...cafes) {
  const days = {};
  readFile(canteen, true, days);
  for (const text of cafes) readFile(text, false, days);
  const values = Object.fromEntries(POINTS.map((p) => [p.id, []]));
  for (const points of Object.values(days)) {
    for (const [id, receipts] of Object.entries(points)) {
      const times = [...receipts.values()].sort((a, b) => a - b);
      points[id] = times;
      for (let t = START; t <= END; t += STEP) {
        const obs = sample(times, t);
        if (obs) values[id].push(obs.load);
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

function loadStatus(load, low, high) {
  if (load <= low) return "free";
  return load >= high ? "high" : "moderate";
}

function demoPointStatuses(days, id, { low, high }, outsideHigh) {
  const statusesByDay = {};
  for (const [day, points] of Object.entries(days)) {
    const times = points[id];
    if (!times?.length) continue;

    const statuses = {};
    let status;
    let previous;
    let previousHigh;
    for (let minute = START; minute <= END; minute += STEP) {
      const obs = sample(times, minute, true);
      if (!obs) continue;

      const lunch = minute >= LUNCH_START && minute <= LUNCH_END;
      const currentHigh = lunch ? high : outsideHigh;
      const observed = loadStatus(obs.load, low, currentHigh);
      if (!status) status = observed === "high" ? "moderate" : observed;
      else if (observed === previous || (currentHigh > previousHigh && status === "high")) status = observed;
      previous = observed;
      previousHigh = currentHigh;
      statuses[minute] = status;
    }
    statusesByDay[day] = statuses;
  }
  return statusesByDay;
}

export function demoHistoryFromCsv(thresholds, ...transactions) {
  const history = historyFromCsv(...transactions);
  const [header, ...records] = csvRows(thresholds);
  const pointIndex = header?.indexOf("point_id") ?? -1;
  const limitColumn = (name, legacyName) =>
    header?.findIndex((column) => column === name || column === legacyName) ?? -1;
  const highIndex = limitColumn("high_from_load_score", "high_from_receipts_15m");
  if (pointIndex < 0 || highIndex < 0) throw new Error("Проверьте заголовок порогов демо");
  const freeIndex = limitColumn("free_through_load_score", "free_through_receipts_15m");
  const outsideIndex = limitColumn("high_outside_lunch_from_load_score", "high_outside_lunch_from_receipts_15m");
  const demoStatuses = {};

  for (const record of records) {
    const id = record[pointIndex]?.trim();
    const free = record[freeIndex]?.trim();
    const outside = record[outsideIndex]?.trim();
    if (!Object.hasOwn(history.limits, id)) throw new Error("Неизвестная точка демо: " + id);

    const low = free ? Number(free) : history.limits[id].low;
    const high = Number(record[highIndex]);
    const outsideHigh = outside ? Number(outside) : null;
    if (!Number.isFinite(low) || low < 0 || !Number.isFinite(high) || high <= low ||
        (outsideHigh !== null && (!Number.isFinite(outsideHigh) || outsideHigh <= low))) {
      throw new Error("Некорректные пороги загрузки для точки " + id);
    }
    history.limits[id] = { low, high };
    if (outsideHigh !== null) {
      demoStatuses[id] = demoPointStatuses(history.days, id, history.limits[id], outsideHigh);
    }
  }
  return { ...history, demoStatuses };
}

export function evaluate(history, day, minute, fill = false) {
  return POINTS.map((point) => {
    const times = history?.days[day]?.[point.id];
    const obs = sample(times, minute, fill);
    if (!obs) {
      if (fill && times?.length)
        return {
          ...point,
          status: "free",
          count: 0,
          updated: clock(minute),
          lastReceipt: null,
        };
      return { ...point, status: "unknown", count: null, updated: null };
    }
    const { low, high } = history.limits[point.id];
    const status = history.demoStatuses?.[point.id]?.[day]?.[minute] ??
      loadStatus(obs.load, low, high);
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
async function fetchCsv(file, signal) {
  const response = await fetch(import.meta.env.BASE_URL + "data/" + file, { signal });
  if (!response.ok) throw new Error("Не удалось загрузить CSV: " + file);
  return response.text();
}

function fetchTransactions(signal) {
  const files = [
    "cafeteria_transactions.csv",
    "adjacent_cafes_transactions.csv",
    "buffet_building_2_transactions.csv",
    "buffet_building_3_transactions.csv",
    ...POINTS.filter(({ synthetic }) => synthetic).map(({ id }) => id + "_transactions.csv"),
  ];
  return Promise.all(files.map((file) => fetchCsv(file, signal)));
}
export async function fetchHistory(signal) {
  const [thresholds, transactions] = await Promise.all([
    fetchCsv("demo_load_thresholds.csv", signal),
    fetchTransactions(signal),
  ]);
  return demoHistoryFromCsv(thresholds, ...transactions);
}

export function menusFromCsv(canteen, ...cafes) {
  const menus = Object.fromEntries(POINTS.map(({ id }) => [id, new Map()]));
  for (const [text, fixedPoint] of [
    [canteen, POINTS[0]],
    ...cafes.map((text) => [text, null]),
  ]) {
    const [header, ...records] = csvRows(text);
    const dishIndex = header.indexOf("dish");
    const priceIndex = header.indexOf("unit_price_rub");
    const locationIndex = header.indexOf("location");
    const timeIndex = header.indexOf("datetime");
    if ([dishIndex, priceIndex, timeIndex].includes(-1) || (!fixedPoint && locationIndex < 0))
      throw new Error("Проверьте заголовок CSV");

    for (const record of records) {
      const point =
        fixedPoint ??
        POINTS.find(
          ({ csvName, name }) => (csvName ?? name) === record[locationIndex],
        );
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

export async function fetchMenus(signal) {
  return menusFromCsv(...await fetchTransactions(signal));
}
export function firstPeak(history, day) {
  const peakPoints = ["canteen", "coffee"];
  if (history?.days[day]?.rostics?.length) peakPoints.push("rostics");
  for (let t = START; t <= END; t += STEP) {
    const points = evaluate(history, day, t).filter(({ id }) =>
      peakPoints.includes(id),
    );
    if (points.every(({ status }) => status === "high")) return t;
  }
  return null;
}
