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
export function evaluate(history, day, minute, fill = false) {
  return POINTS.map((point) => {
    const times = history?.days[day]?.[point.id];
    const obs = sample(times, minute);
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
    const { low, high } = history.limits[point.synthetic ? "canteen" : point.id];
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
    "buffet_building_2_transactions.csv",
    "buffet_building_3_transactions.csv",
    ...POINTS.filter(({ synthetic }) => synthetic).map(({ id }) => id + "_transactions.csv"),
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

const donerMenuItems = new Map([
  { name: "Ролл с курицей", price: 179 },
  { name: "Сэндвич с курицей", price: 169 },
].map((dish) => [dish.name.toLowerCase(), dish]));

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
      const donerDish = donerMenuItems.get(name.toLowerCase());
      if (donerDish && point.id !== "doner") continue;
      const menuName = donerDish?.name ?? name;
      const menu = menus[point.id];
      if (!menu.has(menuName) || time > menu.get(menuName).time) {
        menu.set(menuName, { name: menuName, price, time });
      }
    }
  }
  for (const dish of donerMenuItems.values()) {
    if (!menus.doner.has(dish.name)) menus.doner.set(dish.name, dish);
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
  for (let t = START; t <= END; t += STEP) {
    if (evaluate(history, day, t).every((p) => p.synthetic || p.status === "high")) return t;
  }
  return null;
}
