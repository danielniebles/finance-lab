// Prisma config for prod-spending-blocks.mjs: the database comes only from
// TARGET_DATABASE_URL. The main prisma.config.ts always lets .env.local win,
// so a migration meant for production would silently run on the local DB.
import path from "node:path";
import { defineConfig, env } from "prisma/config";

const root = path.resolve(import.meta.dirname, "..");

export default defineConfig({
  schema: path.join(root, "prisma/schema.prisma"),
  migrations: { path: path.join(root, "prisma/migrations") },
  engine: "classic",
  datasource: { url: env("TARGET_DATABASE_URL"), directUrl: env("TARGET_DATABASE_URL") },
});
