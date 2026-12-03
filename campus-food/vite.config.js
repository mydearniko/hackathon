import { defineConfig } from "vite";
import clientLogs from "./client-logs.js";

export default defineConfig({
  base: "./",
  plugins: [clientLogs()],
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
