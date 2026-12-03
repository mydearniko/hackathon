const ENDPOINT = "/__client-logs";
const enabled =
  import.meta.env.DEV || import.meta.env.VITE_CLIENT_LOGS === "1";
const session = Math.random().toString(36).slice(2, 10);
const pending = [];
const MAX_ENTRIES = 200;
const MAX_MESSAGE = 4000;
const original = { error: console.error, warn: console.warn };
let installed = false;
let timer = null;

function text(value) {
  if (typeof value === "string") return value;
  if (value instanceof Error) return value.message;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}
function add(level, args, extra = {}) {
  const message = args.map(text).join(" ").slice(0, MAX_MESSAGE);
  const last = pending.at(-1);
  if (last && last.level === level && last.message === message) {
    last.count = (last.count ?? 1) + 1;
    last.lastAt = new Date().toISOString();
    return last;
  }
  const entry = {
    ts: new Date().toISOString(),
    level,
    session,
    url: location.href,
    message,
    ...extra,
  };
  pending.push(entry);
  if (pending.length > MAX_ENTRIES)
    pending.splice(0, pending.length - MAX_ENTRIES);
  return entry;
}
function send(beacon = false) {
  if (!enabled || !pending.length) return;
  const body = JSON.stringify({ entries: pending.splice(0, pending.length) });
  if (beacon && navigator.sendBeacon) {
    navigator.sendBeacon(ENDPOINT, body);
    return;
  }
  fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    keepalive: true,
  }).catch(() => {});
}
function schedule() {
  if (!enabled || timer) return;
  timer = setTimeout(() => {
    timer = null;
    send();
  }, 800);
}

export const log = {
  info(message, extra) {
    const entry = add("info", [message], extra);
    schedule();
    return entry;
  },
  warn(message, extra) {
    original.warn(message);
    const entry = add("warn", [message], extra);
    schedule();
    return entry;
  },
  error(message, extra) {
    original.error(message);
    const entry = add("error", [message], extra);
    schedule();
    return entry;
  },
};

export function installLogging() {
  if (installed) return;
  installed = true;
  console.error = (...args) => {
    original.error(...args);
    add("error", args);
    schedule();
  };
  console.warn = (...args) => {
    original.warn(...args);
    add("warn", args);
    schedule();
  };
  window.addEventListener("error", (event) => {
    add("error", [event.message], {
      stack: event.error?.stack,
      source: event.filename,
      line: event.lineno,
      column: event.colno,
    });
    schedule();
  });
  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason;
    add("error", ["Unhandled rejection: " + text(reason)], {
      stack: reason?.stack,
    });
    schedule();
  });
  window.addEventListener("pagehide", () => send(true));
  window.__clientLogs = {
    session,
    pending: () => pending.slice(),
    flush: () => send(),
    error: (message, extra) => log.error(message, extra),
    warn: (message, extra) => log.warn(message, extra),
  };
  if (enabled) log.info("Клиентская сессия запущена");
}
