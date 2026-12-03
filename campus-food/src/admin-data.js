import { POINTS, csvRows } from "./load.js";

function validDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const stamp = new Date(date + "T00:00:00Z");
  return Number.isFinite(stamp.getTime()) && stamp.toISOString().slice(0, 10) === date;
}

function priceInKopeks(value) {
  if (!value?.trim()) return null;
  const price = Number(value);
  return Number.isFinite(price) && price >= 0 ? Math.round(price * 100) : null;
}

function addCost(a, b) {
  return a === null || b === null ? null : a + b;
}

function emptyWaste() {
  return { byDay: new Map(), dates: [], dishes: [] };
}

function writeoffsFromCsv(text) {
  if (!text) return emptyWaste();
  const [header, ...records] = csvRows(text);
  const index = (name) => header?.indexOf(name) ?? -1;
  const dateIndex = index("date");
  const dishIndex = index("dish");
  const portionsIndex = index("written_off_portions");
  const costIndex = index("unit_cost_rub");
  const preparedIndex = index("prepared_portions");
  if ([dateIndex, dishIndex, portionsIndex].includes(-1)) {
    throw new Error("Проверьте заголовок файла списаний");
  }

  const byDay = new Map();
  const dishNames = new Set();
  for (const row of records) {
    const date = row[dateIndex]?.trim() ?? "";
    const dish = row[dishIndex]?.trim();
    const value = row[portionsIndex]?.trim();
    const portions = Number(value);
    if (!validDate(date) || !dish || !value ||
        !Number.isSafeInteger(portions) || portions < 0) continue;

    const preparedValue = preparedIndex < 0 ? "" : row[preparedIndex]?.trim() ?? "";
    const prepared = preparedValue ? Number(preparedValue) : null;
    if (prepared !== null &&
        (!Number.isSafeInteger(prepared) || prepared < 0)) continue;

    const dishes = byDay.get(date) ?? new Map();
    const old = dishes.get(dish) ?? {
      portions: 0,
      cost: 0,
      prepared: 0,
      preparedKnown: false,
    };
    const unitCost = priceInKopeks(row[costIndex]);
    const cost = portions === 0 ? 0 : unitCost === null ? null : portions * unitCost;
    dishes.set(dish, {
      portions: old.portions + portions,
      cost: addCost(old.cost, cost),
      prepared: prepared === null ? old.prepared : old.prepared + prepared,
      preparedKnown: old.preparedKnown || prepared !== null,
    });
    byDay.set(date, dishes);
    dishNames.add(dish);
  }
  return {
    byDay,
    dates: [...byDay.keys()].sort(),
    dishes: [...dishNames].sort((a, b) => a.localeCompare(b, "ru")),
  };
}

function salesFromCsv(text, pointId, filterLocation = false) {
  const [header, ...records] = csvRows(text);
  const index = (name) => header?.indexOf(name) ?? -1;
  const idIndex = index("receipt_id");
  const timeIndex = index("datetime");
  const locationIndex = index("location");
  const dishIndex = index("dish");
  const quantityIndex = index("quantity");
  const priceIndex = index("unit_price_rub");
  if (
    [timeIndex, dishIndex, quantityIndex, priceIndex].includes(-1) ||
    (filterLocation && locationIndex < 0)
  ) {
    throw new Error("Проверьте заголовок файла продаж");
  }

  const point = POINTS.find((item) => item.id === pointId) ?? POINTS[0];
  const pointName = point.csvName ?? point.name;
  const salesByDay = new Map();
  const dishNames = new Set();
  for (const row of records) {
    if (filterLocation && row[locationIndex]?.trim() !== pointName) continue;
    const timestamp = /^(\d{4}-\d{2}-\d{2}) ([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(
      row[timeIndex]?.trim() ?? "",
    );
    const dish = row[dishIndex]?.trim();
    const quantity = Number(row[quantityIndex]);
    const price = priceInKopeks(row[priceIndex]);
    if (!timestamp || !validDate(timestamp[1]) || !dish || price === null ||
        !Number.isSafeInteger(quantity) || quantity <= 0) continue;

    const [, date, hour, minute] = timestamp;
    const halfHour = Number(hour) * 2 + Math.floor(Number(minute) / 30);
    const receiptId = idIndex < 0 ? null : row[idIndex]?.trim() || null;
    const sales = salesByDay.get(date) ?? [];
    sales.push({
      dish,
      halfHour,
      quantity,
      revenue: quantity * price,
      receiptId,
    });
    salesByDay.set(date, sales);
    dishNames.add(dish);
  }
  return { salesByDay, dishNames };
}

function parseMapping(text) {
  if (!text) return null;
  const [header, ...records] = csvRows(text);
  const cafeteriaDishIndex = header?.indexOf("cafeteria_dish") ?? -1;
  const cafeDishIndex = header?.indexOf("cafe_dish") ?? -1;
  if ([cafeteriaDishIndex, cafeDishIndex].includes(-1)) {
    throw new Error("Проверьте заголовок соответствий меню");
  }
  return records
    .map((row) => ({
      cafeteriaDish: row[cafeteriaDishIndex]?.trim() ?? "",
      cafeDish: row[cafeDishIndex]?.trim() ?? "",
    }))
    .filter((row) => row.cafeteriaDish && row.cafeDish);
}

export function dashboardFromCsv(
  production,
  transactions,
  pointId = POINTS[0].id,
  options = {},
) {
  const waste = writeoffsFromCsv(production);
  const { salesByDay, dishNames } = salesFromCsv(
    transactions,
    pointId,
    Boolean(options.filterLocation),
  );
  const dishes = new Set([...waste.dishes, ...dishNames]);
  return {
    pointId,
    waste,
    salesByDay,
    dates: [...new Set([...waste.dates, ...salesByDay.keys()])].sort(),
    dishes: [...dishes].sort((a, b) => a.localeCompare(b, "ru")),
    menuMapping: parseMapping(options.mapping),
  };
}

export function mergeDashboards(dashboards) {
  const points = Object.fromEntries(dashboards.map((data) => [data.pointId, data]));
  return {
    points,
    dates: [...new Set(dashboards.flatMap((data) => data.dates))].sort(),
    dishes: [...new Set(dashboards.flatMap((data) => data.dishes))].sort((a, b) =>
      a.localeCompare(b, "ru"),
    ),
    menuMapping: points[POINTS[0].id]?.menuMapping ?? null,
    menuMappings: Object.fromEntries(
      dashboards
        .filter((data) => data.menuMapping)
        .map((data) => [data.pointId, data.menuMapping]),
    ),
  };
}

const DASHBOARD_SOURCES = [
  {
    pointId: "canteen",
    transactions: "cafeteria_transactions.csv",
    production: "cafeteria_production.csv",
    mapping: "menu_mapping.csv",
  },
  {
    pointId: "entrance",
    transactions: "adjacent_cafes_transactions.csv",
    filterLocation: true,
  },
  {
    pointId: "coffee",
    transactions: "adjacent_cafes_transactions.csv",
    filterLocation: true,
  },
  {
    pointId: "buffet2",
    transactions: "buffet_building_2_transactions.csv",
    production: "buffet_building_2_production.csv",
    mapping: "buffet_building_2_menu_mapping.csv",
  },
  {
    pointId: "buffet3",
    transactions: "buffet_building_3_transactions.csv",
    production: "buffet_building_3_production.csv",
    mapping: "buffet_building_3_menu_mapping.csv",
  },
];

export async function fetchDashboard(signal) {
  const files = [
    ...new Set(
      DASHBOARD_SOURCES.flatMap(({ transactions, production, mapping }) =>
        [transactions, production, mapping].filter(Boolean),
      ),
    ),
  ];
  const texts = await Promise.all(
    files.map(async (file) => {
      const response = await fetch(import.meta.env.BASE_URL + "data/" + file, {
        signal,
      });
      if (!response.ok) throw new Error("Не удалось загрузить " + file);
      return response.text();
    }),
  );
  const byFile = Object.fromEntries(files.map((file, index) => [file, texts[index]]));
  const dashboards = DASHBOARD_SOURCES.map((source) =>
    dashboardFromCsv(
      source.production ? byFile[source.production] : null,
      byFile[source.transactions],
      source.pointId,
      {
        filterLocation: source.filterLocation,
        mapping: source.mapping ? byFile[source.mapping] : null,
      },
    ),
  );
  return mergeDashboards(dashboards);
}

export function dishDemand(soldByDish, discardedByDish) {
  if (!soldByDish?.length) return null;
  const sold = new Map(soldByDish);
  const discarded = new Map(discardedByDish ?? []);
  const names = new Set([...sold.keys(), ...discarded.keys()]);
  const totalSold = [...sold.values()].reduce((sum, portions) => sum + portions, 0);
  const dishes = [...names].map((name) => ({
    name,
    sold: sold.get(name) ?? 0,
    discarded: discarded.get(name) ?? null,
  }));
  const largest = Math.max(...dishes.map((row) => row.sold));
  const smallest = Math.min(...dishes.map((row) => row.sold));
  return {
    totalSold,
    leaders: dishes.filter((row) => row.sold === largest),
    lowest: largest === smallest ? [] : dishes.filter((row) => row.sold === smallest),
  };
}

export function dayStats(data, date, dish, pointId = POINTS[0].id) {
  const source = data?.points?.[pointId] ?? data;
  const sales = source?.salesByDay?.get(date);
  const halfHourlySales = Array(48).fill(0);
  const soldByDish = new Map();
  const receiptIds = new Set();
  let first = halfHourlySales.length;
  let last = -1;
  let sold = 0;
  let revenue = 0;
  let allRevenue = 0;
  for (const row of sales ?? []) {
    soldByDish.set(row.dish, (soldByDish.get(row.dish) ?? 0) + row.quantity);
    if (row.receiptId) receiptIds.add(row.receiptId);
    allRevenue += row.revenue;
    if (dish && row.dish !== dish) continue;
    first = Math.min(first, row.halfHour);
    last = Math.max(last, row.halfHour);
    revenue += row.revenue;
    halfHourlySales[row.halfHour] += row.revenue;
    sold += row.quantity;
  }
  const dayWriteoffs = source?.waste?.byDay?.get(date);
  const entries = [...(dayWriteoffs ?? [])];
  const writeoffs = entries
    .filter(([name]) => !dish || name === dish)
    .map(([, row]) => row);
  const preparedKnown = writeoffs.some((row) => row.preparedKnown);
  const prepared = preparedKnown
    ? writeoffs.reduce(
        (sum, row) => sum + (row.preparedKnown ? row.prepared : 0),
        0,
      )
    : null;
  const discarded = writeoffs.length
    ? writeoffs.reduce((sum, row) => sum + row.portions, 0)
    : null;
  const halfHourly = halfHourlySales.slice(first, last + 1).map((value, index) => ({
    halfHour: first + index,
    revenue: value / 100,
  }));
  return {
    halfHourly,
    soldByDish: sales ? [...soldByDish] : null,
    discardedByDish: dayWriteoffs
      ? entries.map(([name, row]) => [name, row.portions])
      : null,
    revenue: sales ? revenue / 100 : null,
    sold: sales ? sold : null,
    receipts: sales ? receiptIds.size : null,
    averageCheck: sales && receiptIds.size ? allRevenue / receiptIds.size / 100 : null,
    prepared,
    writeoffRate: prepared ? discarded / prepared : null,
    discarded,
    wasteCost:
      writeoffs.length && writeoffs.every(({ cost }) => cost !== null)
        ? writeoffs.reduce((sum, row) => sum + row.cost, 0) / 100
        : null,
    menuMapping: source?.menuMapping ?? data?.menuMapping ?? null,
    dishes: source?.dishes ?? data?.dishes ?? [],
  };
}
