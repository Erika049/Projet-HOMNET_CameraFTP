import { createTheme, type MantineColorsTuple } from "@mantine/core";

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
});
