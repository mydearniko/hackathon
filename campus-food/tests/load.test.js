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
const source = (name) =>
  readFileSync(
    new URL("../public/data/" + name + ".csv", import.meta.url),
    "utf8",
  );
const archive = historyFromCsv(
  source("cafeteria_transactions"),
  source("adjacent_cafes_transactions"),
);

test("три состояния в архиве и пик для воспроизведения", () => {
  const states = (t) => evaluate(archive, "2026-11-20", t).map((p) => p.status);
  assert.deepEqual(states(725), ["free", "moderate", "high"]);
  assert.deepEqual(states(780), ["high", "high", "high"]);
  assert.deepEqual(states(655), ["unknown", "free", "moderate"]);
  assert.equal(firstPeak(archive, "2026-11-20"), 780);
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
    evaluate(history, "2026-11-20", 735).map((p) => p.count),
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
    liveRows(payload, now).map((p) => p.status),
    ["high", "unknown", "unknown"],
  );
  assert.ok(
    liveRows({ points: [rec("canteen", 0), rec("canteen", 0)] }, now).every(
      (p) => p.status === "unknown",
    ),
  );
  assert.ok(liveRows(null, now).every((p) => p.status === "unknown"));
});
