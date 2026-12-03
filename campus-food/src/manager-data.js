import { POINTS, START, END, STEP, sample, csvRows } from "./load.js";
import { forecastDates } from "./forecast.js";

const WEEK = ["Пн", "Вт", "Ср", "Чт", "Пт"];
const HOURS = [10, 11, 12, 13, 14, 15];
const MAPPING_FILES = {
  entrance: "menu_mapping.csv",
  coffee: "menu_mapping.csv",
  buffet2: "buffet_building_2_menu_mapping.csv",
  buffet3: "buffet_building_3_menu_mapping.csv",
};

const weekday = (day) =>
  (new Date(day + "T12:00:00Z").getUTCDay() + 6) % 7;
const clock = (minute) =>
  String(Math.floor(minute / 60)).padStart(2, "0") +
  ":" +
  String(minute % 60).padStart(2, "0");
const mean = (values) =>
  values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
const round = (value, digits = 1) =>
  value == null ? null : Math.round(value * 10 ** digits) / 10 ** digits;

function peak(profile) {
  const top = Math.max(...profile);
  if (!top) return null;
  const apex = profile.indexOf(top);
  let start = apex;
  while (start > 0 && profile[start - 1] >= 0.8 * top) start -= 1;
  return { apex, start };
}

function pearson(xs, ys) {
  if (xs.length < 2) return null;
  const mx = mean(xs);
  const my = mean(ys);
  let xx = 0;
  let yy = 0;
  let xy = 0;
  for (let i = 0; i < xs.length; i++) {
    xx += (xs[i] - mx) ** 2;
    yy += (ys[i] - my) ** 2;
    xy += (xs[i] - mx) * (ys[i] - my);
  }
  return xx && yy ? xy / Math.sqrt(xx * yy) : null;
}

export function mappingFile(pointId) {
  return MAPPING_FILES[pointId] ?? null;
}

export async function fetchMappings(pointId, signal) {
  const file = mappingFile(pointId);
  if (!file) return [];
  const response = await fetch(import.meta.env.BASE_URL + "data/" + file, {
    signal,
  });
  if (!response.ok) throw new Error("Не удалось загрузить " + file);
  const [header, ...rows] = csvRows(await response.text());
  const sourceIndex = header.indexOf("cafeteria_dish");
  const dishIndex = header.indexOf("cafe_dish");
  if (sourceIndex < 0 || dishIndex < 0) return [];
  return rows
    .map((row) => ({ source: row[sourceIndex], dish: row[dishIndex] }))
    .filter((row) => row.source && row.dish);
}

export function buildManagerReport({ history, dashboard, pointId, pairs = [] }) {
  const point = POINTS.find((item) => item.id === pointId);
  const canteen = POINTS[0];
  if (!history || !dashboard || !point || point.id === canteen.id) return null;
  const pointData = dashboard.points?.[pointId];
  if (!pointData) return null;

  const days = Object.keys(history.days ?? {}).sort();
  const common = days.filter((day) => history.days[day]?.[pointId]?.length);
  const canteenLimits = history.limits?.[canteen.id] ?? { low: 0, high: 1 };
  const pointLimits = history.limits?.[pointId] ?? { low: 0, high: 1 };

  const flow = (id, day, minute) => {
    const observed = sample(history.days?.[day]?.[id], minute);
    return observed ? observed.count : null;
  };

  const countHigh = (id) => {
    const values = [];
    for (const day of days) {
      const times = history.days?.[day]?.[id];
      for (let minute = START; minute <= END; minute += STEP) {
        const observed = sample(times, minute);
        if (observed) values.push(observed.count);
      }
    }
    values.sort((a, b) => a - b);
    return values.length ? values[Math.floor(values.length * 0.8)] ?? 1 : 1;
  };
  const canteenHigh = countHigh(canteen.id);
  const cafeHigh = countHigh(pointId);

  const heat = (id) => {
    const matrix = [];
    for (let wd = 0; wd < 5; wd++) {
      const sampleDays = common.filter((day) => weekday(day) === wd);
      const row = [];
      for (const hour of HOURS) {
        const values = [];
        for (const day of sampleDays) {
          for (const minute of [
            hour * 60 + 15,
            hour * 60 + 30,
            hour * 60 + 45,
            hour * 60 + 60,
          ]) {
            if (minute > END) continue;
            const value = flow(id, day, minute);
            if (value != null) values.push(value);
          }
        }
        row.push(values.length ? round(mean(values), 1) : null);
      }
      matrix.push(row);
    }
    return matrix;
  };

  const lags = [];
  for (const day of common) {
    const minutes = [];
    for (let minute = START; minute <= END; minute += STEP) {
      if (flow(canteen.id, day, minute) != null && flow(pointId, day, minute) != null) {
        minutes.push(minute);
      }
    }
    if (minutes.length < 2) continue;
    const canteenProfile = minutes.map((minute) => flow(canteen.id, day, minute));
    const cafeProfile = minutes.map((minute) => flow(pointId, day, minute));
    const canteenPeak = peak(canteenProfile);
    const cafePeak = peak(cafeProfile);
    if (!canteenPeak || !cafePeak) continue;
    lags.push({
      date: day,
      canteen: clock(minutes[canteenPeak.apex]),
      cafe: clock(minutes[cafePeak.start]),
      lag: minutes[cafePeak.start] - minutes[canteenPeak.apex],
    });
  }
  const sortedLags = lags.map((row) => row.lag).sort((a, b) => a - b);
  const medianLag = sortedLags.length
    ? sortedLags.length % 2
      ? sortedLags[Math.floor(sortedLags.length / 2)]
      : (sortedLags[sortedLags.length / 2 - 1] + sortedLags[sortedLags.length / 2]) / 2
    : null;

  const active = [];
  for (const day of common) {
    for (let slot = 0; slot < 96; slot++) {
      const minute = slot * 15 + 15;
      if (minute > END) continue;
      if (flow(canteen.id, day, minute) != null) active.push({ day, slot, minute });
    }
  }
  const high = active.filter(({ minute, day }) => flow(canteen.id, day, minute) >= canteenHigh);
  const other = active.filter(({ minute, day }) => flow(canteen.id, day, minute) < canteenHigh);

  const portions = new Map();
  const dishQty = new Map();
  const dishRevenue = new Map();
  for (const [day, rows] of pointData.salesByDay ?? []) {
    for (const row of rows) {
      const key = day + "|" + row.slot + "|" + row.dish;
      portions.set(key, (portions.get(key) ?? 0) + row.quantity);
      dishQty.set(row.dish, (dishQty.get(row.dish) ?? 0) + row.quantity);
      dishRevenue.set(row.dish, (dishRevenue.get(row.dish) ?? 0) + row.revenue);
    }
  }
  const portion = (day, slot, dish) => portions.get(day + "|" + slot + "|" + dish) ?? 0;

  const dishes = pairs
    .map(({ source, dish }) => {
      const average = (intervals) =>
        intervals.length
          ? mean(intervals.map(({ day, slot }) => portion(day, slot, dish)))
          : null;
      const highAverage = average(high);
      const otherAverage = average(other);
      return {
        source,
        dish,
        r: pearson(
          active.map(({ day, minute }) => flow(canteen.id, day, minute)),
          active.map(({ day, slot }) => portion(day, slot, dish)),
        ),
        high: highAverage,
        other: otherAverage,
        delta:
          highAverage == null || otherAverage == null
            ? null
            : highAverage - otherAverage,
      };
    })
    .sort((a, b) => (b.delta ?? -Infinity) - (a.delta ?? -Infinity));

  const wasteByDay = dashboard.points?.canteen?.waste?.byDay;
  const dates = forecastDates(history);
  const rules = WEEK.map((name, wd) => {
    const sampleDays = common.filter((day) => weekday(day) === wd);
    const wasteSample = wasteByDay
      ? [...wasteByDay.entries()]
          .filter(([day]) => weekday(day) === wd)
          .map(([, dishes]) =>
            [...dishes.values()].reduce((sum, row) => sum + row.portions, 0),
          )
      : [];
    const row = {
      date: dates[wd],
      weekday: name,
      waste: wasteSample.length ? round(mean(wasteSample), 1) : null,
      transfers: 0,
      revenue: 0,
    };
    if (!sampleDays.length || !pairs.length) return row;
    const candidates = [];
    for (let slot = 0; slot < 96; slot++) {
      const minute = slot * 15 + 15;
      if (minute > END) continue;
      const demandValues = sampleDays.map((day) => flow(canteen.id, day, minute));
      if (demandValues.some((value) => value == null)) continue;
      const demand = mean(demandValues);
      if (demand < canteenHigh) continue;
      const cafeValues = sampleDays
        .map((day) => flow(pointId, day, minute))
        .filter((value) => value != null);
      const cafeFlow = cafeValues.length ? mean(cafeValues) : 0;
      const transfers = Math.floor(
        Math.min(demand * 0.2, cafeHigh - cafeFlow),
      );
      if (transfers < 1) continue;
      const dish = [...pairs]
        .map((pair) => pair.dish)
        .sort(
          (a, b) =>
            mean(sampleDays.map((day) => portion(day, slot, b))) -
            mean(sampleDays.map((day) => portion(day, slot, a))),
        )[0];
      if (!sampleDays.some((day) => portion(day, slot, dish) > 0)) continue;
      const sold = dishQty.get(dish) ?? 0;
      const price = sold ? (dishRevenue.get(dish) ?? 0) / sold : 0;
      candidates.push({
        transfers,
        demand,
        slot,
        dish,
        revenue: Math.round((price * transfers) / 100),
      });
    }
    if (!candidates.length) return row;
    candidates.sort(
      (a, b) =>
        b.transfers - a.transfers ||
        b.demand - a.demand ||
        a.slot - b.slot,
    );
    const best = candidates[0];
    return {
      ...row,
      window: clock(best.slot * 15) + "–" + clock(best.slot * 15 + 15),
      dish: best.dish,
      transfers: best.transfers,
      revenue: best.revenue,
    };
  });

  return {
    period: [days[0], days.at(-1)],
    hours: HOURS,
    canteen: {
      id: canteen.id,
      name: canteen.name,
      low: canteenLimits.low,
      high: canteenHigh,
    },
    point: {
      id: point.id,
      name: point.name,
      csvName: point.csvName,
      heat: {
        [canteen.name]: heat(canteen.id),
        [point.name]: heat(point.id),
      },
      lags,
      medianLag,
      samples: [high.length, other.length],
      limit: cafeHigh,
      low: pointLimits.low,
      dishes,
      rules,
    },
  };
}
