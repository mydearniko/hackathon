import { useSyncExternalStore } from "react";
import { END, START, STEP } from "./load.js";

const key = "obed-ryadom.demo-clock";
// 14:30 — после обеденного пика: к этому времени уже видна умная распродажа остатков.
const initial = { day: "2026-11-20", minute: 14 * 60 + 30 };
let memory = null;

function snapshot() {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return memory;
  }
}

function decode(raw) {
  try {
    const value = JSON.parse(raw);
    if (/^\d{4}-\d{2}-\d{2}$/.test(value?.day) && Number.isInteger(value.minute) &&
        value.minute >= START && value.minute <= END && value.minute % STEP === 0) return value;
  } catch { /* Use the initial demo position for an unreadable saved selection. */ }
  return initial;
}

export function readDemoClock() {
  return decode(snapshot());
}

export function setDemoClock(change) {
  memory = JSON.stringify({ ...readDemoClock(), ...change });
  try {
    window.localStorage.setItem(key, memory);
  } catch { /* Keep the demo usable if browser storage is unavailable. */ }
  window.dispatchEvent(new Event(key));
}

function subscribe(listener) {
  function onStorage(event) {
    if (event.key === key || event.key === null) listener();
  }
  window.addEventListener("storage", onStorage);
  window.addEventListener(key, listener);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(key, listener);
  };
}

export function useDemoClock() {
  return decode(useSyncExternalStore(subscribe, snapshot));
}
