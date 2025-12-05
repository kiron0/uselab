import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["./src/index.ts"],
  format: ["cjs"],
  dts: true,
  clean: true,
  minify: "terser",
  target: "es2018",
  treeshake: true,
});
