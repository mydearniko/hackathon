import { MAX_LOAD_PER_RECEIPT, POINTS, evaluate, highLimitAt } from "./load.js";

export const FLOW_ADVICE_KEY = "obed-ryadom.flow-advice";
export const flowAdviceKey = (sourceId) => FLOW_ADVICE_KEY + "." + sourceId;
export const MAX_REDIRECT_SHARE = 0.2;
export function demoTimestamp({ day, minute }) {
  return Date.parse(day + "T00:00:00+04:00") + minute * 60_000;
}

export function startFlowAdvice(sourceId, targetId, duration, now = Date.now()) {
  const expiresAt = now + duration * 60_000;
  if (!Number.isSafeInteger(duration) || duration <= 0 ||
      !Number.isSafeInteger(expiresAt) || expiresAt > 8.64e15 ||
      sourceId === targetId || ![sourceId, targetId].every(id => POINTS.some(point => point.id === id))) return null;
  return { sourceId, targetId, issuedAt: now, expiresAt };
}

export function planFlowRedirect(history, sourceId, day, minute, routes) {
  const rows = evaluate(history, day, minute, true);
  const source = rows.find(point => point.id === sourceId);
  if (!source || source.status === "unknown") return { action: "unknown" };
  const candidates = rows
    .filter(point => point.id !== sourceId && point.status === "free" && Number.isFinite(routes[point.id]?.distance))
    .map(point => {
      const high = highLimitAt(history.limits[point.id].high, history.outsideHighLimits?.[point.id], minute);
      const reserve = Math.ceil((high - point.load) / MAX_LOAD_PER_RECEIPT) - 1;
      return { ...point, reserve, route: routes[point.id] };
    })
    .filter(point => point.reserve > 0)
    .sort((a, b) => a.route.distance - b.route.distance || b.reserve - a.reserve || a.id.localeCompare(b.id));
  const target = candidates[0];
  if (!target) return { action: "none", source };
  const visitors = Math.min(Math.floor(source.count * MAX_REDIRECT_SHARE), target.reserve);
  return { action: "redirect", source, target, visitors };
}

export function parseFlowAdvice(raw, now = Date.now(), demoNow) {
  try {
    const advice = JSON.parse(raw);
    if (!advice || advice.sourceId === advice.targetId ||
        !Number.isSafeInteger(advice.expiresAt) || advice.expiresAt <= now ||
        advice.expiresAt > 8.64e15) return null;
    const source = POINTS.find(({ id }) => id === advice.sourceId);
    const target = POINTS.find(({ id }) => id === advice.targetId);
    if (!source || !target) return null;
    // Calendar-slot records belong to the retired scheduler. Never reactivate them.
    if ("startsAt" in advice) return null;
    const issuedAt = advice.issuedAt ?? 0; // Original immediate notices stored only their expiry.
    if (!Number.isSafeInteger(issuedAt) || issuedAt < 0 || issuedAt > now || issuedAt >= advice.expiresAt) return null;
    const demoExpiresAt = advice.demoIssuedAt + (advice.expiresAt - issuedAt);
    if (advice.demoIssuedAt != null && (!Number.isSafeInteger(demoExpiresAt) ||
        demoNow < advice.demoIssuedAt || demoNow >= demoExpiresAt)) return null;
    return { source, target, expiresAt: advice.expiresAt, demoExpiresAt: advice.demoIssuedAt == null ? null : demoExpiresAt };
  } catch {
    return null;
  }
}

export function readActiveFlowAdvice(storage, now, demoNow) {
  const keys = [FLOW_ADVICE_KEY, ...POINTS.map(({ id }) => flowAdviceKey(id))];
  const active = new Map();
  for (const key of keys) {
    const raw = storage.getItem(key);
    if (raw === null) continue;
    const advice = parseFlowAdvice(raw, now, demoNow);
    if (advice) active.set(advice.source.id, { ...advice, key });
    else if (storage.getItem(key) === raw) storage.removeItem(key);
  }
  return [...active.values()];
}
