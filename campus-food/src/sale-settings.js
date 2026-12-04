import { useEffect, useState } from "react";

export const SALE_ENABLED_KEY = "campus-food:smart-sale";
const SALE_CHANGED = "campus-food:smart-sale-changed";

let fallback = true;

export function readSaleEnabled() {
  try {
    const stored = window.localStorage.getItem(SALE_ENABLED_KEY);
    if (stored !== null) fallback = stored !== "0";
  } catch {
    // Приватный режим: настройка живёт только в памяти вкладки.
  }
  return fallback;
}

export function setSaleEnabled(enabled) {
  fallback = enabled;
  try {
    window.localStorage.setItem(SALE_ENABLED_KEY, enabled ? "1" : "0");
  } catch {
    // Настройка всё равно применится через fallback и событие ниже.
  }
  window.dispatchEvent(new Event(SALE_CHANGED));
}

export function useSaleEnabled() {
  const [enabled, setEnabled] = useState(readSaleEnabled);
  useEffect(() => {
    const update = () => setEnabled(readSaleEnabled());
    window.addEventListener(SALE_CHANGED, update);
    window.addEventListener("storage", update);
    return () => {
      window.removeEventListener(SALE_CHANGED, update);
      window.removeEventListener("storage", update);
    };
  }, []);
  return [enabled, setSaleEnabled];
}
