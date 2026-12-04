import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  historyFromCsv,
  demoHistoryFromCsv,
  csvRows,
  evaluate,
  firstPeak,
  liveRows,
  menusFromCsv,
  MAX_AGE,
  START,
  END,
  STEP,
} from "../src/load.js";
import { cheapestLunch, fitsLunchBudget, sortPlaces } from "../src/sort.js";
import { lunchLagWarmth } from "../src/map-lag.js";
import { FLOW_ADVICE_KEY, demoTimestamp, flowAdviceKey, parseFlowAdvice, planFlowRedirect, readActiveFlowAdvice, startFlowAdvice } from "../src/flow-advice.js";
import {
  dashboardFromCsv,
  dayStats,
  dishDemand,
  mergeDashboards,
} from "../src/admin-data.js";
import {
  arrivalMinutes,
  forecastDates,
  forecastRows,
  recommendation,
  rowsFor,
} from "../src/forecast.js";
const source = (name) =>
  readFileSync(
    new URL("../public/data/" + name + ".csv", import.meta.url),
    "utf8",
  );
const archive = demoHistoryFromCsv(
  source("demo_load_thresholds"),
  source("cafeteria_transactions"),
  source("adjacent_cafes_transactions"),
  source("buffet_building_2_transactions"),
  source("buffet_building_3_transactions"),
  source("rostics_transactions"),
  source("khlebnitsa_transactions"),
  source("doner_transactions"),
);

const flowDay = "2026-11-20";
const flowRoutes = { coffee: { distance: 45 }, entrance: { distance: 100 }, buffet3: { distance: 150 } };
const flowHistory = {
  days: { [flowDay]: { buffet2: [720, 721, 722, 723, 730, 780], coffee: [710, 740, 780], entrance: [710, 780], buffet3: [710, 780] } },
  limits: { buffet2: { low: 2, high: 5 }, coffee: { low: 1, high: 4 }, entrance: { low: 2, high: 12 }, buffet3: { low: 2, high: 25 } },
};

test("ближайшая свободная точка имеет приоритет над большим резервом", () => {
  const plan = planFlowRedirect(flowHistory, "buffet2", flowDay, 730, flowRoutes);
  assert.equal(plan.target.id, "coffee");
  assert.ok(plan.visitors <= plan.target.reserve);
  assert.equal(plan.target.status, "free");
});

test("при смене времени демо занятая ближняя точка уступает следующей свободной", () => {
  assert.equal(planFlowRedirect(flowHistory, "buffet2", flowDay, 740, flowRoutes).target.id, "entrance");
  assert.equal(planFlowRedirect(flowHistory, "buffet2", flowDay, 740, { coffee: { distance: 2 } }).action, "none");
  assert.equal(planFlowRedirect(flowHistory, "buffet2", "2026-11-21", 730, flowRoutes).action, "unknown");
  assert.equal(planFlowRedirect(flowHistory, "buffet2", flowDay, 730, { buffet2: { distance: 0 } }).action, "none");
});

test("переход за срок рекомендации на шкале демо прекращает её показ", () => {
  const demoIssuedAt = demoTimestamp({ day: flowDay, minute: 730 });
  const now = Date.now();
  const raw = JSON.stringify({ ...startFlowAdvice("buffet2", "coffee", 10, now), demoIssuedAt });
  assert.ok(parseFlowAdvice(raw, now, demoIssuedAt));
  assert.equal(parseFlowAdvice(raw, now, demoIssuedAt + 600_000), null);
  assert.equal(parseFlowAdvice(raw, now + 600_000, demoIssuedAt), null);
});

test("перенаправление сразу действует произвольное число полных минут с момента нажатия", () => {
  const now = Date.parse("2026-12-04T12:31:42+04:00");
  const route = startFlowAdvice("canteen", "entrance", 23, now);
  const stored = JSON.stringify(route);
  assert.equal(route.expiresAt, now + 23 * 60_000);
  assert.equal(parseFlowAdvice(stored, now).target.id, "entrance");
  assert.ok(parseFlowAdvice(stored, route.expiresAt - 1));
  assert.equal(parseFlowAdvice(stored, route.expiresAt), null);
  for (const duration of [0, -2, 1.5, NaN, Infinity]) {
    assert.equal(startFlowAdvice("canteen", "entrance", duration, now), null);
  }
  assert.equal(startFlowAdvice("canteen", "canteen", 5, now), null);
});

test("старые отложенные записи не включаются, действующие немедленные сохраняются", () => {
  const now = Date.now();
  const legacy = { sourceId: "canteen", targetId: "entrance", expiresAt: now + 120_000 };
  assert.ok(parseFlowAdvice(JSON.stringify(legacy), now));
  const scheduled = JSON.stringify({ ...legacy, startsAt: now + 60_000 });
  assert.equal(parseFlowAdvice(scheduled, now), null);
  assert.equal(parseFlowAdvice(scheduled, now + 60_000), null);
});

test("уведомления разных заведений хранятся и истекают независимо, включая старый формат", () => {
  const now = Date.parse("2026-12-04T09:00:00Z");
  const records = new Map([
    [FLOW_ADVICE_KEY, JSON.stringify(startFlowAdvice("canteen", "entrance", 15, now))],
    [flowAdviceKey("buffet2"), JSON.stringify(startFlowAdvice("buffet2", "buffet3", 30, now))],
    [flowAdviceKey("coffee"), JSON.stringify(startFlowAdvice("coffee", "entrance", 60, now))],
  ]);
  const storage = {
    getItem: key => records.get(key) ?? null,
    removeItem: key => records.delete(key),
  };
  const sourceIds = time => readActiveFlowAdvice(storage, time).map(notice => notice.source.id);
  assert.deepEqual(sourceIds(now), ["canteen", "coffee", "buffet2"]);
  storage.removeItem(flowAdviceKey("coffee"));
  assert.deepEqual(sourceIds(now), ["canteen", "buffet2"]);
  assert.deepEqual(sourceIds(now + 15 * 60_000), ["buffet2"]);
  assert.equal(records.has(FLOW_ADVICE_KEY), false);
});

test("до 150 ₽ остаются обеденные блюда, отсортированные по цене", () => {
  const menus = menusFromCsv(
    source("cafeteria_transactions"),
    source("adjacent_cafes_transactions"),
    source("buffet_building_2_transactions"),
    source("buffet_building_3_transactions"),
  );
  const points = Object.entries(menus).map(([id, menu]) => ({
    name: id,
    lunch: cheapestLunch(menu),
  }));
  const result = points
    .filter(({ lunch }) => fitsLunchBudget(lunch, 150))
    .map(({ lunch: { name, price } }) => ({ name, price }))
    .sort((a, b) => a.price - b.price);
  assert.deepEqual(result, [
    { name: "Самса с курицей", price: 105 },
    { name: "Борщ", price: 125 },
    { name: "Суп дня", price: 139 },
  ]);
  assert.equal(cheapestLunch([{ name: "Чай чёрный", price: 50 }]), null);
  assert.equal(fitsLunchBudget({ price: 150 }, 150), true);
  assert.equal(fitsLunchBudget(null, 150), false);
  assert.equal(fitsLunchBudget(null, null), true);
});

test("средний чек учитывает полную покупку, а неизвестные значения всегда в конце", () => {
  const csv = [
    "receipt_id,datetime,quantity,unit_price_rub",
    "A,2026-11-20 12:05:00,2,90",
    "A,2026-11-20 12:05:00,1,80",
    "B,2026-11-20 12:10:00,1,500",
    "B,2026-11-20 12:10:00,1,",
    "A,2026-11-21 12:05:00,1,140",
  ].join("\n");
  const history = historyFromCsv(csv);
  assert.equal(history.averageChecks.canteen, 200);
  assert.deepEqual(history.days["2026-11-20"].canteen, [725, 730]);

  const points = [
    { name: "А", averageCheck: 200, distance: 300, status: "moderate" },
    { name: "Б", averageCheck: null, distance: null, status: "unknown" },
    { name: "В", averageCheck: 150, distance: 400, status: "free" },
  ];
  for (const [mode, first] of [["price", "В"], ["distance", "А"], ["load", "В"]]) {
    const ascending = sortPlaces(points, mode, "asc").map(({ name }) => name);
    assert.equal(ascending[0], first);
    assert.deepEqual(sortPlaces(points, mode, "desc").map(({ name }) => name),
      [ascending[1], ascending[0], "Б"]);
  }
});

test("несколько критериев сортировки применяются по приоритету и в своём направлении", () => {
  const places = [
    { name: "А", status: "free", averageCheck: 200, distance: 300 },
    { name: "Б", status: "moderate", averageCheck: 100, distance: 500 },
    { name: "В", status: "free", averageCheck: 150, distance: 400 },
    { name: "Г", status: "free", averageCheck: 150, distance: 450 },
    { name: "Д", status: "free", averageCheck: null, distance: 600 },
  ];
  const criteria = [
    { mode: "load", direction: "asc" },
    { mode: "price", direction: "asc" },
    { mode: "distance", direction: "desc" },
  ];
  assert.deepEqual(sortPlaces(places, criteria).map(({ name }) => name), ["Г", "В", "А", "Д", "Б"]);
  assert.deepEqual(sortPlaces(places, []).map(({ name }) => name), ["А", "Б", "В", "Г", "Д"]);
});

test("меню собираются из чеков каждой точки", () => {
  const menus = menusFromCsv(
    source("cafeteria_transactions"),
    source("adjacent_cafes_transactions"),
    source("buffet_building_2_transactions"),
    source("buffet_building_3_transactions"),
    source("rostics_transactions"),
    source("khlebnitsa_transactions"),
    source("doner_transactions"),
  );
  assert.ok(menus.canteen.some(({ name }) => name === "Борщ"));
  assert.ok(menus.rostics.some(({ name }) => name === "Твистер с курицей"));
  assert.ok(menus.doner.some(({ name }) => name === "Донер с курицей"));
  assert.ok(menus.khlebnitsa.length > 0);
});

test("три состояния в архиве и пик для воспроизведения", () => {
  const states = (t) =>
    evaluate(archive, "2026-11-20", t)
      .map((p) => p.status)
      .slice(0, 3);
  assert.deepEqual(states(725), ["free", "free", "free"]);
  assert.deepEqual(states(780), ["high", "moderate", "high"]);
  assert.deepEqual(states(655), ["unknown", "free", "free"]);
  assert.equal(firstPeak(archive, "2026-11-20"), 780);
});

test("подсветка демо запаздывает и ослабевает с расстоянием от столовой", () => {
  const day = "2026-11-20";
  const before = lunchLagWarmth(archive, day, 760);
  const rising = lunchLagWarmth(archive, day, 775);
  const peak = lunchLagWarmth(archive, day, 795);
  const cooled = lunchLagWarmth(archive, day, 870);
  assert.equal(before.buffet2, 0);
  assert.ok(rising.buffet2 > 0 && rising.buffet2 < peak.buffet2);
  assert.ok(peak.entrance > peak.buffet2 && peak.buffet2 > peak.rostics);
  assert.equal(peak.khlebnitsa, 0);
  assert.equal(peak.doner, 0);
  assert.equal(cooled.buffet2, 0);
  assert.equal(peak.canteen, undefined);
  assert.deepEqual(lunchLagWarmth(archive, "2026-12-01", 795), {});
  assert.equal(evaluate(archive, day, 795, true).find(({ id }) => id === "buffet2").status, "free");
});

test("буфеты 2 и 3 не опережают столовые в начале пика и доходят максимум до оранжевого", () => {
  const canteens = ["canteen", "coffee"];
  const peakPoints = [...canteens, "rostics"];
  const buffetCounts = { entrance: [], buffet2: [], buffet3: [] };
  assert.deepEqual(archive.limits.canteen, archive.limits.coffee);
  assert.deepEqual(archive.limits.canteen, archive.limits.rostics);
  for (const day of Object.keys(archive.days)) {
    const peak = firstPeak(archive, day);
    assert.notEqual(peak, null, day);
    assert.deepEqual(
      evaluate(archive, day, peak).filter(({ status }) => status === "high").map(({ id }) => id),
      peakPoints,
      day,
    );
    const highSlots = { canteen: 0, coffee: 0 };
    let canteensPeaked = false;
    for (let minute = START; minute <= END; minute += STEP) {
      const lunch = minute >= 760 && minute <= 810;
      const points = evaluate(archive, day, minute, true);
      const main = points.filter(({ id }) => canteens.includes(id));
      canteensPeaked ||= main.every(({ status }) => status === "high");
      for (const { id, status, count } of points.filter(({ id }) => peakPoints.includes(id))) {
        if (minute < 760) assert.notEqual(status, "high", `${day}, ${minute}, ${id}`);
        if (minute >= 780 && minute <= 810) {
          assert.equal(status, "high", `${day}, ${minute}, ${id}`);
          if (canteens.includes(id)) assert.ok(count >= 19, `${day}, ${minute}, ${id}`);
        }
      }
      for (const { id, status, synthetic } of points) {
        if (lunch || synthetic) {
          assert.ok(status !== "high" || (lunch && peakPoints.includes(id)), `${day}, ${minute}, ${id}`);
        } else if (buffetCounts[id] && status !== "unknown") {
          buffetCounts[id].push(status);
        }
        if (id === "buffet2" || id === "buffet3") {
          assert.notEqual(status, "high", `${day}, ${minute}, ${id}`);
          if (!canteensPeaked && main.some(({ status }) => status === "free")) {
            assert.equal(status, "free", `${day}, ${minute}, ${id}`);
          }
        }
        if (canteens.includes(id) && status === "high") highSlots[id]++;
      }
    }
    assert.ok(highSlots.canteen >= highSlots.coffee, day);
  }
  for (const [id, statuses] of Object.entries(buffetCounts)) {
    const red = statuses.filter((status) => status === "high").length;
    assert.ok(statuses.includes("free") && statuses.includes("moderate"), id);
    if (id === "entrance") assert.ok(red > 0 && red < statuses.length / 10, id);
  }
});

test("буфет меняет цвет только после подтверждения соседним замером", () => {
  const buffet3 = (minute) => evaluate(archive, "2026-11-20", minute).find(({ id }) => id === "buffet3");
  assert.equal(buffet3(705).status, "free");
  assert.equal(buffet3(710).status, "free");
  assert.equal(buffet3(790).status, "free");
  assert.equal(buffet3(795).status, "moderate");
  assert.equal(buffet3(800).status, "moderate");
  assert.equal(buffet3(805).status, "free");
});
test("буфеты 2 и 3 корпусов читаются из своих CSV", () => {
  const buffetArchive = historyFromCsv(
    source("cafeteria_transactions"),
    source("adjacent_cafes_transactions"),
    source("buffet_building_2_transactions"),
    source("buffet_building_3_transactions"),
  );
  const rows = evaluate(buffetArchive, "2026-11-09", 765);
  const buffet2 = rows.find((p) => p.id === "buffet2");
  const buffet3 = rows.find((p) => p.id === "buffet3");
  assert.equal(buffet2.status, "high");
  assert.equal(buffet3.status, "moderate");
  assert.deepEqual([buffet2.count, buffet3.count], [5, 4]);
});

test("недавние чеки сильнее влияют на загрузку, а после затишья она снижается", () => {
  const rows = [
    "receipt_id,datetime",
    "a,2026-11-20 12:46:00",
    "b,2026-11-20 12:47:00",
    "c,2026-11-20 12:48:00",
    "d,2026-11-20 12:49:00",
    "e,2026-11-21 12:56:00",
    "f,2026-11-21 12:57:00",
    "g,2026-11-21 12:58:00",
    "h,2026-11-21 12:59:00",
  ].join("\n");
  const history = demoHistoryFromCsv(
    "point_id,high_from_load_score,free_through_load_score\ncanteen,5,2.25",
    rows,
  );
  const first = evaluate(history, "2026-11-20", 780, true)[0];
  const burst = evaluate(history, "2026-11-21", 780, true)[0];
  const later = evaluate(history, "2026-11-21", 790, true)[0];
  const quiet = evaluate(history, "2026-11-21", 795, true)[0];
  assert.deepEqual([first.count, burst.count, later.count, quiet.count], [4, 4, 4, 0]);
  assert.deepEqual([first.status, burst.status, later.status, quiet.status], [
    "moderate", "high", "moderate", "free",
  ]);
});
test("каждый чек один раз, окно открыто слева, одинаковые ID в разных кафе независимы", () => {
  const header = "receipt_id,datetime,dish\n";
  const date = "2026-11-20 ";
  const row = (id, time) => id + "," + date + time + ':00,"суп, салат"';
  const cafeteria =
    header +
    [
      row("a", "12:00"),
      row("a", "12:00"),
      row("b", "12:01"),
      row("c", "12:15"),
      row("c", "12:15"),
    ].join("\n");
  const cafes =
    "receipt_id,datetime,location\na," +
    date +
    "12:15:00,Кафе у входа\na," +
    date +
    "12:15:00,Кофейня в корпусе Б";
  const history = historyFromCsv(cafeteria, cafes);
  assert.deepEqual(
    evaluate(history, "2026-11-20", 735)
      .map((p) => p.count)
      .slice(0, 3),
    [2, 1, 1],
  );
  assert.ok(
    evaluate(history, "2026-11-21", 735).every((p) => p.status === "unknown"),
  );
  assert.ok(
    evaluate(history, "2026-11-20", 736).every((p) => p.status === "unknown"),
  );
});
test("вне покрытия нет данных, а ноль чеков внутри покрытия — измеримый ноль", () => {
  const day = "2026-11-20";
  const history = historyFromCsv(
    `receipt_id,datetime\na,${day} 12:00:00\nb,${day} 12:30:00`,
  );
  const at = (minute) => evaluate(history, day, minute)[0];
  assert.deepEqual(
    [at(715).status, at(715).count, at(715).updated],
    ["unknown", null, null],
  );
  assert.equal(at(745).count, 0);
  assert.equal(at(745).status, "free");
  assert.equal(at(750).count, 1);
  assert.equal(at(751).status, "unknown");
});
test("прогноз строится на следующую учебную неделю по тем же дням", () => {
  assert.deepEqual(forecastDates(archive), [
    "2026-11-30",
    "2026-12-01",
    "2026-12-02",
    "2026-12-03",
    "2026-12-04",
  ]);
  const forecast = forecastRows(archive, "2026-11-30", 780);
  assert.equal(forecast.length, 8);
  for (const point of forecast.slice(0, 5)) {
    assert.equal(point.forecast, true);
    assert.ok(point.count > 0, point.id);
  }
  assert.equal(rowsFor(archive, "2026-11-20", 780)[0].forecast, undefined);
  assert.equal(rowsFor(archive, "2026-11-30", 780)[0].forecast, true);
});

test("время пути и рекомендация к прибытию считаются по правилу", () => {
  assert.equal(arrivalMinutes({ distance: 560 }), 7);
  assert.equal(arrivalMinutes(null), 10);
  assert.equal(recommendation("high", "moderate").tone, "good");
  assert.equal(recommendation("free", "high").tone, "bad");
  assert.equal(recommendation("high", "high").tone, "bad");
  assert.equal(recommendation("free", "moderate").label, "К прибытию умеренно");
  assert.equal(recommendation("unknown", "free").tone, "unknown");
});
test("API проверяет свежесть отдельно, игнорирует будущее, пропуски и дубликаты", () => {
  const now = Date.parse("2026-11-20T13:00:00+04:00");
  const rec = (id, age) => ({
    id,
    status: "high",
    observedAt: new Date(now - age).toISOString(),
  });
  const payload = {
    points: [
      rec("canteen", MAX_AGE),
      rec("entrance", MAX_AGE + 1),
      rec("coffee", -1),
    ],
  };
  assert.deepEqual(
    liveRows(payload, now)
      .map((p) => p.status)
      .slice(0, 3),
    ["high", "unknown", "unknown"],
  );
  assert.ok(
    liveRows({ points: [rec("canteen", 0), rec("canteen", 0)] }, now)
      .slice(0, 3)
      .every((p) => p.status === "unknown"),
  );
  assert.ok(liveRows(null, now).every((p) => p.status === "unknown"));
});

test("сводка спроса показывает лидеров и наименьшие продажи по всем блюдам дня", () => {
  const data = dashboardFromCsv(
    "date,dish,written_off_portions\n" +
      "2026-11-09,Борщ,0\n" +
      "2026-11-09,Паста,3\n" +
      "2026-11-09,Котлета,3",
    "datetime,dish,quantity,unit_price_rub\n" +
      "2026-11-09 12:05:00,Борщ,5,120\n" +
      "2026-11-09 12:10:00,Паста,5,150",
  );
  const stats = dayStats(data, "2026-11-09", "Борщ");
  assert.deepEqual(dishDemand(stats.soldByDish, stats.discardedByDish), {
    totalSold: 10,
    leaders: [
      { name: "Борщ", sold: 5, discarded: 0 },
      { name: "Паста", sold: 5, discarded: 3 },
    ],
    lowest: [{ name: "Котлета", sold: 0, discarded: 3 }],
  });
  assert.equal(dishDemand(null, [["Паста", 3]]), null);
});

test("дата и блюдо одновременно меняют выручку, порции и себестоимость списаний", () => {
  const data = dashboardFromCsv(source("cafeteria_production"), source("cafeteria_transactions"));
  const all = dayStats(data, "2026-11-09");
  assert.deepEqual(
    [all.revenue, all.sold, all.discarded, all.wasteCost],
    [35764, 232, 51, 4093],
  );
  const dish = dayStats(data, "2026-11-20", "Котлета с пюре");
  assert.deepEqual(
    [dish.revenue, dish.sold, dish.discarded, dish.wasteCost],
    [10203, 57, 33, 3069],
  );
  const salad = dayStats(data, "2026-11-09", "Овощной салат");
  assert.equal(salad.wasteCost, 0);
  assert.deepEqual(Object.fromEntries(salad.soldByDish), {
    "Овощной салат": 53, "Паста с курицей": 60, "Котлета с пюре": 73, Борщ: 46,
  });
  assert.deepEqual(Object.fromEntries(salad.discardedByDish), {
    "Котлета с пюре": 17, Борщ: 20, "Паста с курицей": 14, "Овощной салат": 0,
  });
  assert.equal(dayStats(data, "2026-12-01").wasteCost, null);
});

test("выручка группируется по 30 минутам, а списания суммируются за день", () => {
  const data = dashboardFromCsv(
    "date,dish,writeoff_time,written_off_portions,unit_cost_rub\n" +
      "2026-11-09,Борщ,12:30,2,50\n" +
      "2026-11-09,Борщ,15:00,1,60",
    "datetime,dish,quantity,unit_price_rub\n" +
      "2026-11-09 12:29:59,Борщ,5,120\n" +
      "2026-11-09 12:30:00,Борщ,1,120\n" +
      "2026-11-09 13:30,Паста,2,150",
  );
  const stats = dayStats(data, "2026-11-09", "Борщ");
  assert.equal(stats.revenue, 720);
  assert.equal(stats.wasteCost, 160);
  assert.deepEqual(stats.halfHourly, [
    { halfHour: 24, revenue: 600 },
    { halfHour: 25, revenue: 120 },
  ]);
  assert.deepEqual(dayStats(data, "2026-11-09").halfHourly, [
    { halfHour: 24, revenue: 600 },
    { halfHour: 25, revenue: 120 },
    { halfHour: 26, revenue: 0 },
    { halfHour: 27, revenue: 300 },
  ]);
  assert.deepEqual(dayStats(data, "2026-11-09", "Салат").halfHourly, []);
});

test("кабинет собирает все пять точек и разделяет кафе по location", () => {
  const canteen = dashboardFromCsv(
    source("cafeteria_production"),
    source("cafeteria_transactions"),
    "canteen",
  );
  const entrance = dashboardFromCsv(
    null,
    source("adjacent_cafes_transactions"),
    "entrance",
    { filterLocation: true },
  );
  const coffee = dashboardFromCsv(
    null,
    source("adjacent_cafes_transactions"),
    "coffee",
    { filterLocation: true },
  );
  const buffet2 = dashboardFromCsv(
    source("buffet_building_2_production"),
    source("buffet_building_2_transactions"),
    "buffet2",
  );
  const buffet3 = dashboardFromCsv(
    source("buffet_building_3_production"),
    source("buffet_building_3_transactions"),
    "buffet3",
  );
  const data = mergeDashboards([canteen, entrance, coffee, buffet2, buffet3]);

  assert.deepEqual(Object.keys(data.points), [
    "canteen",
    "entrance",
    "coffee",
    "buffet2",
    "buffet3",
  ]);

  const entranceStats = dayStats(data, "2026-11-09", "", "entrance");
  const coffeeStats = dayStats(data, "2026-11-09", "", "coffee");
  const buffet2Stats = dayStats(data, "2026-11-09", "", "buffet2");
  assert.ok(entranceStats.revenue > 0);
  assert.ok(entranceStats.receipts > 0);
  assert.ok(coffeeStats.revenue > 0);
  assert.notEqual(entranceStats.revenue, coffeeStats.revenue);
  assert.ok(buffet2Stats.revenue > 0);
  assert.ok(buffet2Stats.prepared > 0);
  assert.ok(buffet2Stats.wasteCost > 0);
});

test("учебные списания двух точек покрывают весь архив и сходятся с продажами еды", () => {
  const sales = source("adjacent_cafes_transactions");
  const estimates = [
    ["entrance", "buffet_building_5_production_estimate"],
    ["coffee", "cafeteria_building_25_production_estimate"],
  ];
  for (const [id, file] of estimates) {
    const data = dashboardFromCsv(source(file), sales, id, {
      filterLocation: true,
      estimatedProduction: true,
    });
    assert.equal(data.estimatedProduction, true);
    assert.equal(data.dates.length, 15);
    assert.equal(data.waste.byDay.size, data.salesByDay.size);
    for (const date of data.dates) {
      const stats = dayStats(data, date);
      assert.equal(stats.discardedByDish.length, 5);
      assert.ok(stats.discarded > 0 && stats.wasteCost > 0);
      assert.equal(stats.prepared, stats.preparedSold + stats.discarded);
      assert.ok(stats.sold > stats.preparedSold);
      for (const [dish, discarded] of stats.discardedByDish) {
        const dishStats = dayStats(data, date, dish);
        assert.equal(dishStats.prepared, dishStats.sold + discarded);
      }
      assert.equal(dayStats(data, date, "Капучино").discarded, null);
    }
  }
});

test("на каждом дне продажи двух столовых выше остальных точек, производственные балансы сходятся", () => {
  const sources = [
    ["canteen", "cafeteria", "cafeteria_production"],
    ["coffee", "adjacent_cafes", "cafeteria_building_25_production_estimate"],
    ["entrance", "adjacent_cafes", "buffet_building_5_production_estimate"],
    ["buffet2", "buffet_building_2", "buffet_building_2_production"],
    ["buffet3", "buffet_building_3", "buffet_building_3_production"],
    ["rostics", "rostics", "rostics_production"],
    ["khlebnitsa", "khlebnitsa", "khlebnitsa_production"],
    ["doner", "doner", "doner_production"],
  ];
  const locations = sources.map(([id, sales, production]) =>
    dashboardFromCsv(source(production), source(sales + "_transactions"), id, {
      filterLocation: sales === "adjacent_cafes",
    }),
  );
  for (const date of Object.keys(archive.days)) {
    const [main, building25, ...other] = locations.map((location) => dayStats(location, date));
    assert.ok(main.sold >= building25.sold, date);
    assert.ok(other.every(({ sold }) => sold < building25.sold), date);
    for (const stats of [main, building25, ...other]) {
      assert.equal(stats.prepared, stats.preparedSold + stats.discarded, date);
    }
  }
});

test("продажи для сравнения со списаниями не включают напитки", () => {
  const data = dashboardFromCsv(
    source("buffet_building_3_production"),
    source("buffet_building_3_transactions"),
    "buffet3",
  );
  const stats = dayStats(data, "2026-11-27", "", "buffet3");
  assert.equal(stats.sold, 68);
  assert.equal(stats.prepared, 46);
  assert.equal(stats.discarded, 7);
  assert.equal(stats.preparedSold, 39);
  assert.equal(stats.preparedSold, stats.prepared - stats.discarded);

  const drink = dayStats(data, "2026-11-27", "Чай чёрный", "buffet3");
  assert.equal(drink.sold, 15);
  assert.equal(drink.prepared, null);
  assert.equal(drink.preparedSold, 15);
});

const syntheticIds = ["rostics", "khlebnitsa", "doner"];

test("три учебных заведения показывают загрузку, выручку и списания", () => {
  const sales = syntheticIds.map((id) => source(id + "_transactions"));
  const history = historyFromCsv(source("cafeteria_transactions"), ...sales);
  const day = "2026-11-20";
  const sample = evaluate(history, day, 780);
  for (const [index, id] of syntheticIds.entries()) {
    assert.ok(sample.find((point) => point.id === id).count > 0);
    const dashboard = dashboardFromCsv(source(id + "_production"), sales[index], id);
    const stats = dayStats(dashboard, day, "", id);
    assert.ok(stats.revenue > 0);
    assert.ok(stats.wasteCost !== null && stats.wasteCost >= 0);
    assert.ok(dashboard.dates.some((date) => dayStats(dashboard, date, "", id).wasteCost > 0));
    assert.ok(stats.halfHourly.length > 0);
  }
});

test("учебные профили не совпадают и остаются ниже нагрузки столовой", () => {
  const history = historyFromCsv(source("cafeteria_transactions"),
    ...syntheticIds.map((id) => source(id + "_transactions")));
  const seenProfiles = new Set();
  const dayPeaks = new Map();
  const observedTimestamps = new Set(csvRows(source("cafeteria_transactions")).slice(1).map((row) => row[1]));
  const peak = (times) => Math.max(...times.map((minute) =>
    times.filter((time) => minute - 15 < time && time <= minute).length));
  for (const id of syntheticIds) {
    const timestamps = new Set(csvRows(source(id + "_transactions")).slice(1).map((row) => row[1]));
    for (const stamp of timestamps) {
      assert.ok(!observedTimestamps.has(stamp), stamp);
      observedTimestamps.add(stamp);
    }
  }
  for (const [id, ...rest] of syntheticIds.map((id) => [id, ...csvRows(source(id + "_load_15min")).slice(1)])) {
    const daily = new Map();
    for (const [start, , , count] of rest) {
      const day = start.slice(0, 10);
      const minute = Number(start.slice(11, 13)) * 60 + Number(start.slice(14, 16));
      const times = history.days[day][id];
      const checkCount = times.filter((time) => time >= minute && time < minute + 15).length;
      assert.equal(Number(count), checkCount);
      if (!daily.has(day)) daily.set(day, []);
      daily.get(day).push(checkCount);
    }
    assert.equal(daily.size, 15);
    for (const [day, profile] of daily) {
      assert.ok(history.days[day][id].length < history.days[day].canteen.length);
      const signature = profile.join(",");
      assert.ok(!seenProfiles.has(signature));
      seenProfiles.add(signature);
      const maximum = peak(history.days[day][id]);
      assert.ok(maximum < peak(history.days[day].canteen));
      if (!dayPeaks.has(day)) dayPeaks.set(day, new Set());
      assert.ok(!dayPeaks.get(day).has(maximum));
      dayPeaks.get(day).add(maximum);
    }
  }
  assert.equal(seenProfiles.size, 45);
});

test("интервальные сводки считают чеки до границы и показывают статус на ней", () => {
  const summaries = [
    ["buffet2", "buffet_building_2"],
    ["buffet3", "buffet_building_3"],
    ["rostics", "rostics"],
    ["khlebnitsa", "khlebnitsa"],
    ["doner", "doner"],
  ];
  const levelByStatus = { free: "low", moderate: "medium", high: "high" };
  const minute = (stamp) => Number(stamp.slice(11, 13)) * 60 + Number(stamp.slice(14, 16));
  for (const [id, file] of summaries) {
    for (const [start, end, , count, level] of csvRows(source(file + "_load_15min")).slice(1)) {
      const day = start.slice(0, 10);
      const from = minute(start);
      const to = minute(end);
      const label = `${id}, ${start}`;
      assert.equal(to - from, 15, label);
      const times = archive.days[day][id];
      assert.equal(Number(count), times.filter((time) => from <= time && time < to).length, label);
      const { status } = evaluate(archive, day, to, true).find((point) => point.id === id);
      assert.equal(level, levelByStatus[status], label);
    }
  }
});
