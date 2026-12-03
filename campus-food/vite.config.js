import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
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
