import { useState, useEffect } from "react";
import { liveRows } from "./load.js";

export function useLive(url) {
  const [payload, setPayload] = useState(null);
  const [now, setNow] = useState(Date.now);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!url) return;
    let active = true;
    let controller;
    async function refresh() {
      controller?.abort();
      controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 9000);
      try {
        const response = await fetch(url, {
          signal: controller.signal,
          cache: "no-store",
          headers: { Accept: "application/json" },
        });
        if (!response.ok) throw new Error("API");
        const result = await response.json();
        if (!Array.isArray(result?.points)) throw new Error("Неверный формат");
        if (active) {
          setPayload(result);
          setNow(Date.now());
          setFailed(false);
        }
      } catch {
        if (active) {
          setPayload(null);
          setFailed(true);
        }
      } finally {
        clearTimeout(timeout);
      }
    }
    refresh();
    const poll = setInterval(refresh, 30000);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      active = false;
      controller?.abort();
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [url]);
  return { rows: liveRows(payload, now), failed };
}
