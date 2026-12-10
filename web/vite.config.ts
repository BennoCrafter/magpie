import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vitest/config";
import solid from "vite-plugin-solid";

// dev: the Python server (dev/dev.sh) answers /api on :8000
export default defineConfig({
  plugins: [solid(), tailwindcss()],
  server: { proxy: { "/api": `http://localhost:${process.env.PORT || 8000}` } },
  build: { target: "es2022" },
  test: { environment: "node" }, // the tested modules are pure functions
});
