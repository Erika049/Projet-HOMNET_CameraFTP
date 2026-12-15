import type { TableProps } from "@mantine/core";

/**
 * Styles de tableau de la charte HOMNET : en-tête fond #F8FAFC, libellés
 * uppercase 11px #94A3B8, cellules 13px, bordures #E2E8F0, dernière ligne
 * sans bordure. Partagé par toutes les tables des consoles.
 */
export const CHARTE_TABLE_STYLES = {
  thead: { backgroundColor: "#F8FAFC" },
  th: {
    padding: "12px 20px",
    fontSize: 11,
    textTransform: "uppercase",
    color: "#94A3B8",
    fontWeight: 600,
    letterSpacing: "0.5px",
    borderBottom: "1px solid #E2E8F0",
  },
  td: {
    padding: "16px 20px",
    fontSize: 13,
    borderBottom: "1px solid #E2E8F0",
    verticalAlign: "middle",
  },
  tbody: {
    "tr:last-child td": { borderBottom: "none" },
  },
} satisfies NonNullable<TableProps["styles"]>;
