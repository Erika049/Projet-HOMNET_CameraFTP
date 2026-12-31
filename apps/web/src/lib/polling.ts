import type { Query } from "@tanstack/react-query";

/** Traitement en cours (vidéo, archive) : statut et progression suivis de près. */
export const POLL_ACTIVE_MS = 5_000;
/** Demande en attente d'une décision HOMNET : changement attendu, sans urgence. */
export const POLL_WAITING_MS = 15_000;
/** États de caméras, compteurs, dernières images. */
export const POLL_LIVE_MS = 30_000;
/** Données qui changent rarement mais peuvent bouger côté serveur. */
export const POLL_IDLE_MS = 60_000;

/**
 * Intervalle de rafraîchissement automatique adaptatif pour `useQuery({ refetchInterval })` :
 * `activeMs` tant que `isActive(données)` est vrai, `idleMs` sinon. React Query suspend le
 * rafraîchissement quand l'onglet est masqué et recharge au retour sur l'onglet.
 */
export function pollWhile<T>(
  isActive: (data: T) => boolean,
  activeMs: number = POLL_ACTIVE_MS,
  idleMs: number | false = POLL_IDLE_MS,
) {
  return (query: Query<T, Error, T, readonly unknown[]>): number | false =>
    query.state.data !== undefined && isActive(query.state.data) ? activeMs : idleMs;
}
