import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "../../test/render";
import { OfferPage } from "./OfferPage";

describe("OfferPage", () => {
  it("affiche la formule et ses limites", async () => {
    renderWithProviders(<OfferPage />);

    expect(await screen.findByText("Caméras autorisées")).toBeInTheDocument();
    expect(screen.getByText("Formule actuelle")).toBeInTheDocument();
    expect(screen.getByText("Résolution maximale")).toBeInTheDocument();
    expect(screen.getAllByText("Premium").length).toBeGreaterThanOrEqual(1);
  });
});
