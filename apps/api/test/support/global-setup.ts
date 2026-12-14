import { PrismaClient } from "@prisma/client";
import { execSync } from "node:child_process";
import { resolve } from "node:path";

/**
 * Recrée la base PostgreSQL dédiée `<base>_e2e` puis y applique les migrations. Seule cette base
 * de test est supprimée : la base de développement n'est jamais touchée.
 */
export default async function globalSetup(): Promise<void> {
  require("./test-env");
  const target = new URL(process.env.DATABASE_URL as string);
  const name = target.pathname.slice(1);
  if (!/^\w+_e2e$/.test(name)) throw new Error("E2E tests must run on a *_e2e database");

  const admin = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL_ADMIN } } });
  try {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
  } finally {
    await admin.$disconnect();
  }
  execSync("npx prisma migrate deploy", {
    cwd: resolve(__dirname, "../../../.."),
    env: process.env,
    stdio: "pipe",
  });
}
