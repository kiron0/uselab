import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["./src/index.ts"],
  platform: "node",
  format: ["cjs"],
  dts: false,
  clean: true,
  minify: "terser",
  target: "node20",
  treeshake: true,
  splitting: false,
  sourcemap: false,
});
