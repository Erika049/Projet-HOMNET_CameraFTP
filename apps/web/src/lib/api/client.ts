/**
 * Mode démo du portail client : les requêtes passent alors par les données simulées de
 * `features/portal/mock-*.ts`. Les vraies requêtes passent par le client HTTP unique
 * (`lib/api-client.ts`), qui suit le proxy `/api` et rafraîchit la session.
 */
export function isMockModeEnabled(): boolean {
  return import.meta.env.VITE_USE_MOCKS === "true";
}
