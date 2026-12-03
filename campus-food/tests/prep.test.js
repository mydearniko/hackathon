import test from "node:test";
import assert from "node:assert/strict";
import { buildPrepPlan } from "../src/manager-data.js";

const wasteRow = (portions, prepared, cost) => ({
  portions,
  prepared,
  cost,
  preparedKnown: true,
});

const pointData = {
  waste: {
    byDay: new Map([
      [
        "2026-11-20",
        new Map([
          ["Борщ", wasteRow(10, 50, 100000)],
          ["Сэндвич", wasteRow(0, 50, 0)],
          ["Салат", wasteRow(2, 50, 20000)],
          ["Проверить", wasteRow(0, 50, 0)],
          ["Без данных", { portions: 0, prepared: 0, cost: 0, preparedKnown: false }],
        ]),
      ],
      [
        "2026-11-21",
        new Map([
          ["Борщ", wasteRow(10, 50, 100000)],
          ["Сэндвич", wasteRow(0, 50, 0)],
          ["Салат", wasteRow(2, 50, 20000)],
          ["Проверить", wasteRow(0, 50, 0)],
          ["Без данных", { portions: 0, prepared: 0, cost: 0, preparedKnown: false }],
        ]),
      ],
    ]),
    dates: ["2026-11-20", "2026-11-21"],
    dishes: ["Борщ", "Сэндвич", "Салат", "Проверить", "Без данных"],
  },
  salesByDay: new Map([
    [
      "2026-11-20",
      [
        { dish: "Борщ", quantity: 40, revenue: 400000 },
        { dish: "Сэндвич", quantity: 50, revenue: 500000 },
        { dish: "Салат", quantity: 48, revenue: 480000 },
        { dish: "Проверить", quantity: 40, revenue: 400000 },
      ],
    ],
    [
      "2026-11-21",
      [
        { dish: "Борщ", quantity: 40, revenue: 400000 },
        { dish: "Сэндвич", quantity: 50, revenue: 500000 },
        { dish: "Салат", quantity: 48, revenue: 480000 },
        { dish: "Проверить", quantity: 40, revenue: 400000 },
      ],
    ],
  ]),
};

test("план приготовления: меньше, больше, норма и нет данных", () => {
  const plan = buildPrepPlan({ points: { canteen: pointData } }, "canteen");
  assert.equal(plan.days, 2);
  assert.deepEqual(plan.period, ["2026-11-20", "2026-11-21"]);
  assert.equal(plan.target, 0.05);

  const byDish = Object.fromEntries(plan.rows.map((row) => [row.dish, row]));
  assert.equal(byDish["Борщ"].recommendation, "less");
  assert.equal(byDish["Борщ"].delta, 8);
  assert.equal(byDish["Борщ"].effectRub, 800);
  assert.equal(byDish["Сэндвич"].recommendation, "more");
  assert.equal(byDish["Сэндвич"].delta, 3);
  assert.equal(byDish["Сэндвич"].effectRub, 300);
  assert.equal(byDish["Салат"].recommendation, "ok");
  assert.equal(byDish["Проверить"].recommendation, "check");
  assert.equal(byDish["Без данных"].recommendation, "no-data");
  assert.deepEqual(
    plan.rows.map((row) => row.dish),
    ["Борщ", "Сэндвич", "Проверить", "Салат", "Без данных"],
  );
});

test("без производства план не строится", () => {
  assert.equal(
    buildPrepPlan(
      { points: { entrance: { waste: { byDay: new Map(), dates: [], dishes: [] } } } },
      "entrance",
    ),
    null,
  );
});
