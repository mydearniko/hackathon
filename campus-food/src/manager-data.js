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

function peakIndex(profile) {
  const max = Math.max(0, ...profile);
  return max > 0 ? profile.indexOf(max) : -1;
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

export async function fetchMappings(baseId, pointId, signal) {
  const canonical = POINTS[0]?.id;
  let file = null;
  let reverse = false;
  if (baseId === canonical && pointId !== canonical) {
    file = MAPPING_FILES[pointId] ?? null;
  } else if (pointId === canonical && baseId !== canonical) {
    file = MAPPING_FILES[baseId] ?? null;
    reverse = true;
  }
  if (!file) return [];
  const baseUrl = import.meta.env?.BASE_URL ?? "/";
  const response = await fetch(baseUrl + "data/" + file, { signal });
  if (!response.ok) throw new Error("Не удалось загрузить " + file);
  const [header, ...rows] = csvRows(await response.text());
  const sourceIndex = header.indexOf("cafeteria_dish");
  const dishIndex = header.indexOf("cafe_dish");
  if (sourceIndex < 0 || dishIndex < 0) return [];
  return rows
    .map((row) =>
      reverse
        ? { source: row[dishIndex], dish: row[sourceIndex] }
        : { source: row[sourceIndex], dish: row[dishIndex] },
    )
    .filter((row) => row.source && row.dish);
}

export function buildManagerReport({
  history,
  dashboard,
  baseId,
  pointId,
  pairs = [],
}) {
  const base = POINTS.find((item) => item.id === baseId);
  const point = POINTS.find((item) => item.id === pointId);
  if (!history || !dashboard || !base || !point || base.id === point.id) {
    return null;
  }
  const pointData = dashboard.points?.[pointId];
  if (!pointData) return null;

  const days = Object.keys(history.days ?? {}).sort();
  const common = days.filter(
    (day) =>
      history.days[day]?.[base.id]?.length &&
      history.days[day]?.[pointId]?.length,
  );
  if (!common.length) return null;
  const baseLimits = history.limits?.[base.id] ?? { low: 0, high: 1 };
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
  const baseHigh = countHigh(base.id);
  const pointHigh = countHigh(pointId);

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

  const profiles = [];
  for (let minute = START; minute <= END; minute += STEP) {
    const baseValues = [];
    const pointValues = [];
    for (const day of common) {
      const baseValue = flow(base.id, day, minute);
      const pointValue = flow(pointId, day, minute);
      if (baseValue == null || pointValue == null) continue;
      baseValues.push(baseValue);
      pointValues.push(pointValue);
    }
    profiles.push({
      minute,
      base: baseValues.length ? round(mean(baseValues), 2) : null,
      point: pointValues.length ? round(mean(pointValues), 2) : null,
    });
  }

  const profilePeaks = {
    base: profiles[peakIndex(profiles.map((row) => row.base))]?.minute ?? null,
    point: profiles[peakIndex(profiles.map((row) => row.point))]?.minute ?? null,
  };

  const lags = [];
  for (const day of common) {
    const minutes = [];
    for (let minute = START; minute <= END; minute += STEP) {
      if (flow(base.id, day, minute) != null && flow(pointId, day, minute) != null) {
        minutes.push(minute);
      }
    }
    if (minutes.length < 2) continue;
    const baseProfile = minutes.map((minute) => flow(base.id, day, minute));
    const pointProfile = minutes.map((minute) => flow(pointId, day, minute));
    const basePeak = peakIndex(baseProfile);
    const pointPeak = peakIndex(pointProfile);
    if (basePeak < 0 || pointPeak < 0) continue;
    lags.push({
      date: day,
      base: clock(minutes[basePeak]),
      point: clock(minutes[pointPeak]),
      lag: minutes[pointPeak] - minutes[basePeak],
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
      if (flow(base.id, day, minute) != null) active.push({ day, slot, minute });
    }
  }
  const high = active.filter(({ minute, day }) => flow(base.id, day, minute) >= baseHigh);
  const other = active.filter(({ minute, day }) => flow(base.id, day, minute) < baseHigh);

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
          active.map(({ day, minute }) => flow(base.id, day, minute)),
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

  const wasteByDay = dashboard.points?.[base.id]?.waste?.byDay;
  const dates = forecastDates(history);
  const rules =
    base.id === POINTS[0].id
      ? WEEK.map((name, wd) => {
          const sampleDays = common.filter((day) => weekday(day) === wd);
          const wasteSample = wasteByDay
            ? [...wasteByDay.entries()]
                .filter(([day]) => weekday(day) === wd)
                .map(([, dishes]) =>
                  [...dishes.values()].reduce(
                    (sum, row) => sum + row.portions,
                    0,
                  ),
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
            const demandValues = sampleDays.map((day) =>
              flow(base.id, day, minute),
            );
            if (demandValues.some((value) => value == null)) continue;
            const demand = mean(demandValues);
            if (demand < baseHigh) continue;
            const cafeValues = sampleDays
              .map((day) => flow(pointId, day, minute))
              .filter((value) => value != null);
            const cafeFlow = cafeValues.length ? mean(cafeValues) : 0;
            const transfers = Math.floor(
              Math.min(demand * 0.2, pointHigh - cafeFlow),
            );
            if (transfers < 1) continue;
            const dish = [...pairs]
              .map((pair) => pair.dish)
              .sort(
                (a, b) =>
                  mean(sampleDays.map((day) => portion(day, slot, b))) -
                  mean(sampleDays.map((day) => portion(day, slot, a))),
              )[0];
            if (!sampleDays.some((day) => portion(day, slot, dish) > 0)) {
              continue;
            }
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
        })
      : [];

  return {
    period: [common[0], common.at(-1)],
    hours: HOURS,
    base: {
      id: base.id,
      name: base.name,
      low: baseLimits.low,
      high: baseHigh,
    },
    point: {
      id: point.id,
      name: point.name,
      csvName: point.csvName,
      heat: {
        [base.name]: heat(base.id),
        [point.name]: heat(point.id),
      },
      profiles,
      profilePeaks,
      lags,
      medianLag,
      samples: [high.length, other.length],
      limit: pointHigh,
      low: pointLimits.low,
      dishes,
      rules,
    },
  };
}

export const PREP_WINDOW_DAYS = 10;
export const PREP_TARGET = 0.05;

// A preparation plan is deliberately descriptive: it compares what was cooked,
// sold and written off over the recent window and recommends a daily delta.
// It does not promise that the delta is achievable on every single day.
export function buildPrepPlan(
  dashboard,
  pointId,
  { windowDays = PREP_WINDOW_DAYS, target = PREP_TARGET } = {},
) {
  const pointData = dashboard?.points?.[pointId];
  const waste = pointData?.waste;
  if (!waste?.byDay?.size) return null;

  const dates = [...waste.byDay.keys()].sort().slice(-windowDays);
  if (!dates.length) return null;
  const dishes = waste.dishes ?? [];

  const rows = dishes.map((dish) => {
    let prepared = 0;
    let written = 0;
    let cost = 0;
    let costKnown = true;
    let sold = 0;
    let revenue = 0;
    let days = 0;

    for (const day of dates) {
      const row = waste.byDay.get(day)?.get(dish);
      if (!row?.preparedKnown) continue;
      days += 1;
      prepared += row.prepared;
      written += row.portions;
      if (row.cost == null) costKnown = false;
      else cost += row.cost;
      for (const sale of pointData.salesByDay?.get(day) ?? []) {
        if (sale.dish !== dish) continue;
        sold += sale.quantity;
        revenue += sale.revenue;
      }
    }

    if (!days || prepared <= 0) {
      return {
        dish,
        days,
        prepared: 0,
        sold: 0,
        written: 0,
        rate: null,
        recommendation: "no-data",
        delta: 0,
        effectRub: 0,
        reason: "Нет данных о приготовлении",
      };
    }

    const preparedAvg = prepared / days;
    const writtenAvg = written / days;
    const soldAvg = sold / days;
    const rate = written / prepared;
    const unitCost = costKnown && written ? cost / written : null;
    const unitPrice = sold ? revenue / sold : null;
    let recommendation;
    let delta = 0;
    let effectRub = 0;
    let reason;

    if (rate > target + 1e-9) {
      recommendation = "less";
      delta = Math.max(
        1,
        Math.round(writtenAvg - target * preparedAvg),
      );
      effectRub = unitCost == null ? 0 : Math.round((delta * unitCost) / 100);
      reason = `Списания ${Math.round(rate * 100)}% > ${Math.round(target * 100)}%: минус ${delta} порц./день`;
    } else if (written === 0 && sold >= prepared) {
      recommendation = "more";
      delta = Math.max(1, Math.round(preparedAvg * 0.05));
      effectRub = unitPrice == null ? 0 : Math.round((delta * unitPrice) / 100);
      reason = `Списаний нет, продано всё: плюс ${delta} порц./день`;
    } else if (written === 0) {
      recommendation = "check";
      reason =
        "Списаний нет, но продано меньше приготовленного — проверить данные";
    } else {
      recommendation = "ok";
      reason = `Списания ${Math.round(rate * 100)}% — в норме`;
    }

    return {
      dish,
      days,
      prepared: round(preparedAvg, 1),
      sold: round(soldAvg, 1),
      written: round(writtenAvg, 1),
      rate: round(rate, 3),
      recommendation,
      delta,
      effectRub,
      reason,
    };
  });

  const order = { less: 0, more: 1, check: 2, ok: 3, "no-data": 4 };
  rows.sort(
    (a, b) =>
      order[a.recommendation] - order[b.recommendation] ||
      b.effectRub - a.effectRub ||
      a.dish.localeCompare(b.dish, "ru"),
  );

  return {
    pointId,
    estimated: Boolean(pointData.estimatedProduction),
    period: [dates[0], dates.at(-1)],
    days: dates.length,
    windowDays,
    target,
    rows,
  };
}
