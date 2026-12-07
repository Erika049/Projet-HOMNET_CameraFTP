import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "../../test/render";
import { VideosPage } from "./VideosPage";

describe("VideosPage", () => {
  it("affiche les vidéos, leurs états et les compteurs de l'offre", async () => {
    renderWithProviders(<VideosPage />, { route: "/videos" });

    expect(await screen.findByText("Coulage dalle niveau 3")).toBeInTheDocument();
    expect(screen.getByText("En cours · 62 %")).toBeInTheDocument();
    expect(screen.getByText(/14 min 35 s · 182 Mo/)).toBeInTheDocument();
    expect(screen.getAllByText("Terminée avec avertissement").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Échec").length).toBeGreaterThan(0);
    expect(screen.getByText("7 / 50")).toBeInTheDocument();
    expect(screen.getByText("1 / 2")).toBeInTheDocument();

    expect(screen.getByRole("link", { name: "Nouvelle vidéo" })).toHaveAttribute(
      "href",
      "/videos/nouvelle",
    );
  });
});
