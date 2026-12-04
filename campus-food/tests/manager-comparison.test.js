import test from "node:test";
import assert from "node:assert/strict";
import {
  buildManagerReport,
  fetchMappings,
} from "../src/manager-data.js";

const range = (from, to, step = 1) => {
  const values = [];
  for (let value = from; value <= to; value += step) values.push(value);
  return values;
};

const alphaReceipts = [...range(720, 730), ...range(735, 840, 5)];
const betaReceipts = [
  ...new Set([...range(760, 840, 5), ...range(780, 790)]),
].sort((a, b) => a - b);

const betaSales = new Map([
  [
    "2026-11-30",
    [1, 11, 3, 3, 3, 3, 3, 3, 3].map((quantity, index) => ({
      slot: 47 + index,
      dish: "Сэндвич",
      quantity,
      revenue: quantity * 100,
    })),
  ],
]);

const history = {
  days: {
    "2026-11-30": {
      entrance: alphaReceipts,
      coffee: betaReceipts,
    },
  },
  limits: {
    entrance: { low: 1, high: 9 },
    coffee: { low: 2, high: 9 },
  },
};

const dashboard = {
  points: {
    entrance: {},
    coffee: { salesByDay: betaSales },
  },
};

const pair = [{ source: "Котлета", dish: "Сэндвич" }];

test("пара несвязанных точек: своё тепло, профили, лаг и корреляция блюд", () => {
  const report = buildManagerReport({
    history,
    dashboard,
    baseId: "entrance",
    pointId: "coffee",
    pairs: pair,
  });

  assert.equal(report.base.id, "entrance");
  assert.equal(report.base.low, 1);
  assert.equal(report.base.high, 3);
  assert.equal(report.point.id, "coffee");
  assert.equal(report.point.low, 2);
  assert.equal(report.point.limit, 7);
  assert.deepEqual(report.period, ["2026-11-30", "2026-11-30"]);
  assert.deepEqual(report.point.rules, []);

  const baseHeat = report.point.heat[report.base.name];
  const pointHeat = report.point.heat[report.point.name];
  assert.equal(baseHeat[0][2], 5);
  assert.equal(baseHeat[0][3], 3);
  assert.equal(pointHeat[0][2], 2.5);
  assert.equal(pointHeat[0][3], 5);
  assert.notDeepEqual(baseHeat, pointHeat);

  const profile = (minute) =>
    report.point.profiles.find((row) => row.minute === minute);
  assert.deepEqual(profile(760), { minute: 760, base: 3, point: 1 });
  assert.deepEqual(profile(790), { minute: 790, base: 3, point: 11 });

  assert.deepEqual(report.point.lags, [
    { date: "2026-11-30", base: "12:40", point: "13:10", lag: 30 },
  ]);
  assert.equal(report.point.medianLag, 30);
  assert.deepEqual(report.point.samples, [8, 1]);

  assert.equal(report.point.dishes.length, 1);
  const dish = report.point.dishes[0];
  assert.equal(dish.source, "Котлета");
  assert.equal(dish.dish, "Сэндвич");
  assert.ok(Math.abs(dish.r - 1) < 1e-9);
  assert.equal(dish.high, 4);
  assert.equal(dish.other, 1);
  assert.equal(dish.delta, 3);
});

test("перестановка А и Б меняет знак лага и меняет местами тепло", () => {
  const report = buildManagerReport({
    history,
    dashboard,
    baseId: "coffee",
    pointId: "entrance",
  });

  assert.equal(report.base.id, "coffee");
  assert.equal(report.point.id, "entrance");
  assert.deepEqual(report.point.lags, [
    { date: "2026-11-30", base: "13:10", point: "12:40", lag: -30 },
  ]);
  assert.equal(report.point.medianLag, -30);

  const profile = (minute) =>
    report.point.profiles.find((row) => row.minute === minute);
  assert.deepEqual(profile(760), { minute: 760, base: 1, point: 3 });
  assert.deepEqual(profile(790), { minute: 790, base: 11, point: 3 });

  assert.equal(report.point.heat[report.base.name][0][2], 2.5);
  assert.equal(report.point.heat[report.point.name][0][2], 5);
  assert.deepEqual(report.point.dishes, []);
  assert.deepEqual(report.point.rules, []);
});

test("пики графика берутся из максимумов средних профилей, дневные пики — из максимумов своего дня", () => {
  const report = buildManagerReport({
    history: {
      days: {
        "2026-11-30": {
          entrance: [600, ...alphaReceipts, 900],
          coffee: [600, ...betaReceipts, 900],
        },
        "2026-12-01": {
          entrance: [600, ...Array(25).fill(660), 900],
          coffee: [600, ...Array(24).fill(835), ...Array(4).fill(840), 900],
        },
      },
    },
    dashboard,
    baseId: "entrance",
    pointId: "coffee",
  });

  assert.deepEqual(report.point.profilePeaks, { base: 660, point: 840 });
  assert.deepEqual(report.point.lags.at(-1), {
    date: "2026-12-01", base: "11:00", point: "14:00", lag: 180,
  });
  assert.notEqual(report.point.medianLag, 180);
});

test("без общих дней и для одной и той же точки отчёт не строится", () => {
  const disjoint = {
    days: {
      "2026-11-30": { entrance: alphaReceipts },
      "2026-12-01": { coffee: betaReceipts },
    },
    limits: history.limits,
  };

  assert.equal(
    buildManagerReport({
      history: disjoint,
      dashboard,
      baseId: "entrance",
      pointId: "coffee",
    }),
    null,
  );
  assert.equal(
    buildManagerReport({
      history,
      dashboard,
      baseId: "entrance",
      pointId: "entrance",
    }),
    null,
  );
  assert.equal(
    buildManagerReport({
      history,
      dashboard,
      baseId: "missing",
      pointId: "coffee",
    }),
    null,
  );
});

test("соответствия блюд разворачиваются для обратного порядка", async () => {
  const originalFetch = globalThis.fetch;
  const csv = "cafeteria_dish,cafe_dish\nКотлета,Сэндвич\n";
  globalThis.fetch = async () => ({ ok: true, text: async () => csv });

  try {
    assert.deepEqual(await fetchMappings("canteen", "entrance"), [
      { source: "Котлета", dish: "Сэндвич" },
    ]);
    assert.deepEqual(await fetchMappings("entrance", "canteen"), [
      { source: "Сэндвич", dish: "Котлета" },
    ]);

    let requested = false;
    globalThis.fetch = async () => {
      requested = true;
      return { ok: true, text: async () => csv };
    };
    assert.deepEqual(await fetchMappings("entrance", "coffee"), []);
    assert.equal(requested, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("недельные правила считаются только для исходной столовой", () => {
  const canonicalHistory = {
    ...history,
    days: {
      "2026-11-30": { canteen: alphaReceipts, coffee: betaReceipts },
    },
  };
  const canonicalDashboard = {
    points: {
      canteen: {},
      coffee: { salesByDay: betaSales },
    },
  };

  const report = buildManagerReport({
    history: canonicalHistory,
    dashboard: canonicalDashboard,
    baseId: "canteen",
    pointId: "coffee",
    pairs: pair,
  });

  assert.equal(report.base.id, "canteen");
  assert.equal(report.point.rules.length, 5);
  assert.deepEqual(report.point.rules[0], {
    date: "2026-12-01",
    weekday: "Пн",
    waste: null,
    transfers: 2,
    revenue: 2,
    window: "12:00–12:15",
    dish: "Сэндвич",
  });
});
