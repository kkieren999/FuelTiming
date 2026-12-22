import { defineConfig } from "drizzle-kit";

export default defineConfig({
  out: "./drizzle",
  schema: "./hosted/schema.ts",
  dialect: "sqlite",
});
