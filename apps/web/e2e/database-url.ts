const LOCAL_E2E_DATABASE_URL =
  "postgresql://cameraftp:cameraftp@localhost:5432/cameraftp_e2e?schema=public";

export function resolveE2eDatabaseUrl(): string {
  if (process.env.E2E_DATABASE_URL) return process.env.E2E_DATABASE_URL;
  if (process.env.CI && process.env.DATABASE_URL) {
    const url = new URL(process.env.DATABASE_URL);
    if (!url.pathname.endsWith("_e2e")) url.pathname = `${url.pathname}_e2e`;
    return url.toString();
  }
  return LOCAL_E2E_DATABASE_URL;
}
