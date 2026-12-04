import { createTheme, type MantineColorsTuple } from "@mantine/core";

/** Bleu HOMNET (#0865FE, logo et maquettes). */
const homnet: MantineColorsTuple = [
  "#e8f1ff",
  "#d0e1ff",
  "#a0c1ff",
  "#6c9efe",
  "#4181fe",
  "#256ffe",
  "#0865fe",
  "#0055e3",
  "#004bcb",
  "#0040b3",
];

export const theme = createTheme({
  primaryColor: "homnet",
  primaryShade: 6,
  colors: { homnet },
  fontFamily: "Inter, 'Segoe UI', system-ui, -apple-system, sans-serif",
  headings: {
    fontFamily: "Inter, 'Segoe UI', system-ui, -apple-system, sans-serif",
    fontWeight: "700",
  },
  defaultRadius: "md",
});
