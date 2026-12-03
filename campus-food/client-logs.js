import fs from "node:fs";
import path from "node:path";

const LOG_DIR = path.resolve(process.cwd(), ".logs");
const LOG_FILE = path.join(LOG_DIR, "browser.ndjson");
const MAX_BODY = 512 * 1024;
const MAX_ENTRIES = 100;

function readLogs(limit) {
  try {
    return fs
      .readFileSync(LOG_FILE, "utf8")
      .trim()
      .split("\n")
      .slice(-limit)
      .join("\n");
  } catch {
    return "";
  }
}
function writeLogs(entries) {
  fs.mkdirSync(LOG_DIR, { recursive: true });
  const lines = entries.map((entry) =>
    JSON.stringify({ receivedAt: new Date().toISOString(), ...entry }),
  );
  fs.appendFileSync(LOG_FILE, lines.join("\n") + "\n");
  for (const entry of entries) {
    const frame = String(entry.stack ?? "")
      .split("\n")
      .slice(1, 2)
      .join("")
      .trim();
    console.log(
      `[browser ${entry.level ?? "log"}] ${entry.message ?? ""}${frame ? " — " + frame : ""}`,
    );
  }
}
function middleware(req, res) {
  if (req.method === "GET") {
    const limit = Math.min(
      1000,
      Math.max(
        1,
        Number(new URL(req.url, "http://local").searchParams.get("limit")) ||
          200,
      ),
    );
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.end(readLogs(limit));
    return;
  }
  if (req.method === "DELETE") {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    fs.writeFileSync(LOG_FILE, "");
    res.statusCode = 204;
    res.end();
    return;
  }
  if (req.method !== "POST") {
    res.statusCode = 405;
    res.end();
    return;
  }
  let body = "";
  req.on("data", (chunk) => {
    body += chunk;
    if (body.length > MAX_BODY) {
      res.statusCode = 413;
      res.end();
      req.destroy();
    }
  });
  req.on("end", () => {
    if (res.writableEnded) return;
    try {
      const payload = JSON.parse(body);
      const entries = Array.isArray(payload?.entries)
        ? payload.entries.slice(0, MAX_ENTRIES)
        : [];
      if (entries.length) writeLogs(entries);
    } catch {
      res.statusCode = 400;
      res.end();
      return;
    }
    res.statusCode = 204;
    res.end();
  });
}
export default function clientLogs() {
  return {
    name: "client-logs",
    configureServer(server) {
      server.middlewares.use("/__client-logs", middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use("/__client-logs", middleware);
    },
  };
}
