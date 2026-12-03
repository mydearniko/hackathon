import { defineConfig } from "vite";
import clientLogs from "./client-logs.js";

export default defineConfig({
  base: "./",
  plugins: [clientLogs()],
  server: { host: "127.0.0.1", port: 5173, strictPort: true },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.endsWith("/data/campus-map.json")) return "campus-geography";
        },
      },
    },
  },
});
