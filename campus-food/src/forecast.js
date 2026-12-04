import { POINTS, evaluate, sample } from "./load.js";

const weekday = (day) => new Date(day + "T12:00:00Z").getUTCDay();

export function forecastDates(history) {
  const days = Object.keys(history?.days ?? {}).sort();
  if (!days.length) return [];
  const cursor = new Date(days.at(-1) + "T12:00:00Z");
  const dates = [];
  while (dates.length < 5) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    const day = cursor.toISOString().slice(0, 10);
    if (weekday(day) >= 1 && weekday(day) <= 5) dates.push(day);
  }
  return dates;
}

export function isForecastDay(history, day) {
  return forecastDates(history).includes(day);
}

export function forecastRows(history, day, minute) {
  const target = weekday(day);
  const sources = Object.keys(history?.days ?? {})
    .filter((date) => date < day && weekday(date) === target)
    .sort();

  return POINTS.map((point) => {
    const observations = [];
    for (const date of sources) {
      const observed = sample(history.days[date]?.[point.id], minute);
      if (observed) observations.push(observed);
    }
    if (!observations.length) {
      return {
        ...point,
        status: "unknown",
        count: null,
        updated: null,
        lastReceipt: null,
        forecast: true,
        samples: 0,
      };
    }
    const count = Math.round(
      observations.reduce((sum, value) => sum + value.count, 0) /
        observations.length,
    );
    const load =
      observations.reduce((sum, value) => sum + value.load, 0) /
      observations.length;
    const { low, high } = history.limits[point.id] ?? { low: 0, high: 1 };
    return {
      ...point,
      status: load <= low ? "free" : load >= high ? "high" : "moderate",
      count,
      load,
      updated: null,
      lastReceipt: null,
      forecast: true,
      samples: observations.length,
    };
  });
}

export function rowsFor(history, day, minute) {
  return isForecastDay(history, day)
    ? forecastRows(history, day, minute)
    : evaluate(history, day, minute, true);
}

export function arrivalMinutes(route, speed = 80, fallback = 10) {
  const distance = route?.distance;
  if (!Number.isFinite(distance) || distance <= 0) return fallback;
  return Math.max(1, Math.min(30, Math.round(distance / speed)));
}

export function recommendation(currentStatus, arrivalStatus) {
  if (
    !currentStatus ||
    currentStatus === "unknown" ||
    !arrivalStatus ||
    arrivalStatus === "unknown"
  )
    return { tone: "unknown", label: "Нет прогноза" };
  if (currentStatus === "high" && arrivalStatus !== "high")
    return { tone: "good", label: "К прибытию свободнее" };
  if (currentStatus !== "high" && arrivalStatus === "high")
    return { tone: "bad", label: "К прибытию будет пик" };
  if (currentStatus === "high" && arrivalStatus === "high")
    return { tone: "bad", label: "Пик сохранится" };
  if (currentStatus === arrivalStatus)
    return { tone: "neutral", label: "Без изменений" };
  return {
    tone: "neutral",
    label:
      arrivalStatus === "free" ? "К прибытию свободнее" : "К прибытию умеренно",
  };
}
