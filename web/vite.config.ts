import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vitest/config";
import solid from "@solidjs/vite-plugin";

// dev: the Python server (dev/dev.sh) answers /api on :8000
export default defineConfig({
  plugins: [solid(), tailwindcss()],
  base: "./", // relative URLs, so magpie also works behind a proxy under a subpath like /magpie/
  // host: reachable from other devices on the network, not just this Mac
  server: { host: true, proxy: { "/api": `http://localhost:${process.env.PORT || 8000}` } },
  build: { target: "es2022" },
  test: { environment: "node" }, // the tested modules are pure functions
});
