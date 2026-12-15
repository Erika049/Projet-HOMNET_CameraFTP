import { Table, Tabs, createTheme, type MantineColorsTuple } from "@mantine/core";
import tabsClasses from "./tabs.module.css";

/** Bleu HOMNET de la charte (#2563EB, maquettes), utilisé par toute l'application. */
const homnet: MantineColorsTuple = [
  "#eff6ff",
  "#dbeafe",
  "#bfdbfe",
  "#93c5fd",
  "#60a5fa",
  "#3b82f6",
  "#2563eb",
  "#1d4ed8",
  "#1e40af",
  "#1e3a8a",
];

export const theme = createTheme({
  primaryColor: "homnet",
  colors: { homnet },
  defaultRadius: "md",
  components: {
    Tabs: Tabs.extend({ classNames: { list: tabsClasses.list, tab: tabsClasses.tab } }),
    // En-têtes de tableau de la charte : fond #F8FAFC, 11 px en capitales, texte #64748B.
    Table: Table.extend({
      styles: {
        thead: { backgroundColor: "#F8FAFC" },
        th: {
          fontSize: 11,
          fontWeight: 600,
          textTransform: "uppercase",
          letterSpacing: "0.5px",
          color: "#64748B",
        },
      },
    }),
  },
});
