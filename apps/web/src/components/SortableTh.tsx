import { Table, UnstyledButton } from "@mantine/core";
import type { SortOrder, SortState } from "@camera-ftp/shared";
import type { ReactNode } from "react";
import { IconSortAsc, IconSortDesc, IconSortNone } from "./ui-icons";

/**
 * En-tête de colonne triable (CDC §15.1, PH-14). Un clic trie la colonne (sens par défaut
 * de la colonne), un second clic inverse le sens. `aria-sort` annonce l'état aux lecteurs
 * d'écran ; le style (majuscules 11 px, #94A3B8) reste celui des en-têtes de la charte.
 */
export function SortableTh<F extends string>({
  field,
  sort,
  onSort,
  firstOrder = "asc",
  children,
}: {
  field: F;
  sort: SortState<F>;
  onSort: (next: SortState<F>) => void;
  /** Sens appliqué au premier clic : `desc` pour les dates et volumes (plus récents d'abord). */
  firstOrder?: SortOrder;
  children: ReactNode;
}) {
  const active = sort.sort === field;
  const next: SortState<F> = {
    sort: field,
    order: active ? (sort.order === "asc" ? "desc" : "asc") : firstOrder,
  };
  const Indicator = !active ? IconSortNone : sort.order === "asc" ? IconSortAsc : IconSortDesc;
  return (
    <Table.Th aria-sort={active ? (sort.order === "asc" ? "ascending" : "descending") : "none"}>
      <UnstyledButton
        onClick={() => onSort(next)}
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 4,
          font: "inherit",
          textTransform: "inherit",
          letterSpacing: "inherit",
          color: active ? "#2563EB" : "inherit",
        }}
      >
        {children}
        <Indicator size={13} style={{ opacity: active ? 1 : 0.6, flex: "none" }} />
      </UnstyledButton>
    </Table.Th>
  );
}

/** Tri d'une liste chargée en entier (non paginée), avec comparaison française. */
export function sortRows<T, F extends string>(
  rows: readonly T[],
  sort: SortState<F>,
  value: (row: T, field: F) => string | number | null | undefined,
): T[] {
  const collator = new Intl.Collator("fr", { numeric: true, sensitivity: "base" });
  const direction = sort.order === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const left = value(a, sort.sort);
    const right = value(b, sort.sort);
    // Valeurs absentes toujours en fin de liste, quel que soit le sens.
    if (left === null || left === undefined) return right === null || right === undefined ? 0 : 1;
    if (right === null || right === undefined) return -1;
    const order =
      typeof left === "number" && typeof right === "number"
        ? left - right
        : collator.compare(String(left), String(right));
    return order * direction;
  });
}
