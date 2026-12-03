import { csvRows } from "./load.js";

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

function writeoffsFromCsv(text) {
  const [header, ...records] = csvRows(text);
  const index = (name) => header?.indexOf(name) ?? -1;
  const dateIndex = index("date");
  const dishIndex = index("dish");
  const portionsIndex = index("written_off_portions");
  const costIndex = index("unit_cost_rub");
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

    const dishes = byDay.get(date) ?? new Map();
    const old = dishes.get(dish) ?? { portions: 0, cost: 0 };
    const unitCost = priceInKopeks(row[costIndex]);
    const cost = portions === 0 ? 0 : unitCost === null ? null : portions * unitCost;
    dishes.set(dish, {
      portions: old.portions + portions,
      cost: addCost(old.cost, cost),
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

export function dashboardFromCsv(production, transactions) {
  const waste = writeoffsFromCsv(production);
  const [header, ...records] = csvRows(transactions);
  const index = (name) => header?.indexOf(name) ?? -1;
  const timeIndex = index("datetime");
  const dishIndex = index("dish");
  const quantityIndex = index("quantity");
  const priceIndex = index("unit_price_rub");
  if ([timeIndex, dishIndex, quantityIndex, priceIndex].includes(-1)) {
    throw new Error("Проверьте заголовок файла продаж");
  }
  const salesByDay = new Map();
  const dishNames = new Set(waste.dishes);
  for (const row of records) {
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
    const sales = salesByDay.get(date) ?? [];
    sales.push({ dish, halfHour, quantity, revenue: quantity * price });
    salesByDay.set(date, sales);
    dishNames.add(dish);
  }
  return {
    waste,
    salesByDay,
    dates: [...new Set([...waste.dates, ...salesByDay.keys()])].sort(),
    dishes: [...dishNames].sort((a, b) => a.localeCompare(b, "ru")),
  };
}

export async function fetchDashboard(signal) {
  const files = ["cafeteria_production.csv", "cafeteria_transactions.csv"];
  const texts = await Promise.all(files.map(async (file) => {
    const response = await fetch(import.meta.env.BASE_URL + "data/" + file, { signal });
    if (!response.ok) throw new Error("Не удалось загрузить " + file);
    return response.text();
  }));
  return dashboardFromCsv(...texts);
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

export function dayStats(data, date, dish) {
  const sales = data.salesByDay.get(date);
  const halfHourlySales = Array(48).fill(0);
  const soldByDish = new Map();
  let first = halfHourlySales.length;
  let last = -1;
  let sold = 0;
  let revenue = 0;
  for (const row of sales ?? []) {
    soldByDish.set(row.dish, (soldByDish.get(row.dish) ?? 0) + row.quantity);
    if (dish && row.dish !== dish) continue;
    first = Math.min(first, row.halfHour);
    last = Math.max(last, row.halfHour);
    revenue += row.revenue;
    halfHourlySales[row.halfHour] += row.revenue;
    sold += row.quantity;
  }
  const dayWriteoffs = data.waste.byDay.get(date);
  const entries = [...(dayWriteoffs ?? [])];
  const writeoffs = entries
    .filter(([name]) => !dish || name === dish)
    .map(([, row]) => row);
  const halfHourly = halfHourlySales.slice(first, last + 1).map((value, index) => ({
    halfHour: first + index,
    revenue: value / 100,
  }));
  return {
    halfHourly,
    soldByDish: sales ? [...soldByDish] : null,
    discardedByDish: dayWriteoffs ? entries.map(([name, row]) => [name, row.portions]) : null,
    revenue: sales ? revenue / 100 : null,
    sold: sales ? sold : null,
    discarded: writeoffs.length
      ? writeoffs.reduce((sum, row) => sum + row.portions, 0)
      : null,
    wasteCost: writeoffs.length && writeoffs.every(({ cost }) => cost !== null)
      ? writeoffs.reduce((sum, row) => sum + row.cost, 0) / 100
      : null,
  };
}
