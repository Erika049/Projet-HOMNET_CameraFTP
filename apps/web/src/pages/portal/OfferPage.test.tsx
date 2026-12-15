import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "../../test/render";
import { OfferPage } from "./OfferPage";

describe("OfferPage", () => {
  it("affiche l'offre actuelle, ses droits et l'utilisation", async () => {
    renderWithProviders(<OfferPage />);

    expect(await screen.findByText("Offre actuelle")).toBeInTheDocument();
    expect(screen.getAllByText("Premium").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Jusqu'à 10 caméras")).toBeInTheDocument();
    expect(await screen.findByText("Utilisation actuelle")).toBeInTheDocument();
    expect(screen.getByText("Résiliation")).toBeInTheDocument();
  });
});
