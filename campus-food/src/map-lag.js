import geography from "./data/geography.json" with { type: "json" };
import { evaluate, START, STEP } from "./load.js";
import { distanceTo } from "./routes.js";

const CANTEENS = ["canteen", "coffee"];
const NEAR_DISTANCE = 120;
const MAX_DISTANCE = 300;
const neighbors = Object.entries(geography.points)
  .filter(([id]) => !CANTEENS.includes(id))
  .map(([id, coords]) => [id, CANTEENS.flatMap((source) => {
    const distance = distanceTo(coords, geography.points[source]);
    if (distance >= MAX_DISTANCE) return [];
    const proximity = Math.min(1, (MAX_DISTANCE - distance) / (MAX_DISTANCE - NEAR_DISTANCE));
    return [{ source, delay: STEP + distance / 44, influence: proximity ** 2 * (3 - 2 * proximity) }];
  })]);

// Archive minutes drive this demo overlay. The reports still use the original receipts.
export function lunchLagWarmth(history, day, minute) {
  if (!history?.days[day]) return {};
  const samples = new Map();
  function isPeak(source, slot) {
    if (slot < START) return 0;
    if (!samples.has(slot)) {
      const points = evaluate(history, day, slot, true);
      samples.set(slot, new Set(points.filter(({ status }) => status === "high").map(({ id }) => id)));
    }
    return Number(samples.get(slot).has(source));
  }
  function peakAt(source, time) {
    const slot = Math.floor(time / STEP) * STEP;
    const fraction = (time - slot) / STEP;
    return (1 - fraction) * isPeak(source, slot) + fraction * isPeak(source, slot + STEP);
  }

  return Object.fromEntries(neighbors.map(([id, links]) => {
    let warmth = 0;
    for (const { source, delay, influence } of links) {
      const time = minute - delay;
      const peak = (peakAt(source, time) + peakAt(source, time - STEP) + peakAt(source, time - 2 * STEP)) / 3;
      warmth = Math.max(warmth, peak * influence);
    }
    return [id, warmth];
  }));
}
