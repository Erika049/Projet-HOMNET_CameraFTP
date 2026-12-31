import { z } from "zod";

/**
 * Tri des listes (CDC §15.1, POR-01 / PH-14) : chaque liste paginée accepte `sort` (une
 * colonne autorisée) et `order` (`asc` ou `desc`). Le tri est fait par l'API, sur l'ensemble
 * des résultats filtrés, avant la pagination.
 */
export const SORT_ORDERS = ["asc", "desc"] as const;
export type SortOrder = (typeof SORT_ORDERS)[number];

export interface SortState<F extends string = string> {
  sort: F;
  order: SortOrder;
}

/** Paramètres `sort` / `order` d'une liste, avec ses colonnes triables et son tri par défaut. */
export function sortSchema<const F extends readonly [string, ...string[]]>(
  fields: F,
  defaults: SortState<F[number]>,
) {
  return z.object({
    sort: z.enum(fields, { error: "Colonne de tri inconnue." }).default(defaults.sort as never),
    order: z.enum(SORT_ORDERS, { error: "Ordre de tri invalide." }).default(defaults.order),
  });
}
