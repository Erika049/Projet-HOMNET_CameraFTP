import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "../../test/render";
import { DashboardPage } from "./DashboardPage";

describe("DashboardPage", () => {
  it("affiche la synthèse, les caméras et les dernières images", async () => {
    renderWithProviders(<DashboardPage />);

    expect(await screen.findByText("Bonjour Awa")).toBeInTheDocument();
    expect(
      await screen.findByText(/Entrepôt Bassa ne transmet plus depuis/),
    ).toBeInTheDocument();
    expect(screen.getByText("Dernière image")).toBeInTheDocument();
    expect(screen.getByText("Dernières images")).toBeInTheDocument();

    const thumbnails = await screen.findAllByRole("button", {
      name: /Ouvrir l'image du/,
    });
    expect(thumbnails.length).toBeGreaterThan(0);
  });
});
