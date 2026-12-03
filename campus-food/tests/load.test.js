import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  historyFromCsv,
  evaluate,
  firstPeak,
  liveRows,
  MAX_AGE,
} from "../src/load.js";
import { adminDataFromCsv, adminStats } from "../src/admin-data.js";
const source = (name) =>
  readFileSync(
    new URL("../public/data/" + name + ".csv", import.meta.url),
    "utf8",
  );
const archive = historyFromCsv(
  source("cafeteria_transactions"),
  source("adjacent_cafes_transactions"),
  source("buffet_building_2_transactions"),
  source("buffet_building_3_transactions"),
);

test("три состояния в архиве и пик для воспроизведения", () => {
  const states = (t) =>
    evaluate(archive, "2026-11-20", t)
      .map((p) => p.status)
      .slice(0, 3);
  assert.deepEqual(states(725), ["free", "moderate", "high"]);
  assert.deepEqual(states(780), ["high", "high", "high"]);
  assert.deepEqual(states(655), ["unknown", "free", "moderate"]);
  assert.equal(firstPeak(archive, "2026-11-20"), 780);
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
  assert.equal(buffet3.status, "high");
  assert.ok(buffet2.count > 0 && buffet3.count > 0);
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


test("кабинет заведения считает чеки, выручку, производство и соответствия меню", () => {
  const admin = adminDataFromCsv(
    "receipt_id,datetime,dish,quantity,unit_price_rub,service_minutes\n" +
      "ST1,2026-11-09 10:51:00,Борщ,2,100,3\n" +
      "ST1,2026-11-09 10:51:00,Паста,1,200,3\n" +
      "ST2,2026-11-09 12:00:00,Борщ,1,100,4",
    "receipt_id,datetime,location,dish,quantity,unit_price_rub\n" +
      "CF1,2026-11-09 11:00:00,Кафе у входа,Сэндвич,1,150\n" +
      "CF2,2026-11-09 11:05:00,Кофейня в корпусе Б,Суп дня,1,165",
    "date,writeoff_time,dish,prepared_portions,written_off_portions,unit_cost_rub\n" +
      "2026-11-09,15:00,Борщ,10,2,57\n" +
      "2026-11-09,15:00,Паста,5,1,98",
    "cafeteria_dish,cafe_dish\nБорщ,Суп дня",
  );
  const stats = adminStats(admin, "canteen", "2026-11-09");
  assert.equal(stats.receipts, 2);
  assert.equal(stats.revenue, 500);
  assert.equal(stats.items, 4);
  assert.equal(stats.averageCheck, 250);
  assert.equal(stats.prepared, 15);
  assert.equal(stats.writtenOff, 3);
  assert.equal(stats.wasteCost, 212);
  assert.equal(stats.writeoffRate, 0.2);
  assert.deepEqual(stats.dishes.map((dish) => [dish.name, dish.quantity]), [
    ["Борщ", 3],
    ["Паста", 1],
  ]);
  assert.equal(stats.menuMapping[0].cafeDish, "Суп дня");
  const cafe = adminStats(admin, "entrance", "2026-11-09");
  assert.equal(cafe.receipts, 1);
  assert.equal(cafe.revenue, 150);
  assert.deepEqual(admin.dates, ["2026-11-09"]);
});
