import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "../../test/render";
import { GalleryPage } from "./GalleryPage";

describe("GalleryPage", () => {
  it("affiche la galerie et ouvre la visionneuse", async () => {
    renderWithProviders(<GalleryPage />, { route: "/galerie" });

    expect(
      await screen.findByText(/Chantier Bonapriso – Entrée/),
    ).toBeInTheDocument();

    const images = await screen.findAllByRole("button", {
      name: /Ouvrir l'image du/,
    });
    expect(images.length).toBeGreaterThan(0);

    fireEvent.click(images[0]!);

    expect(await screen.findByText("Informations")).toBeInTheDocument();
    expect(screen.getByText(/Image 1 \/ \d+/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Image suivante" }));
    expect(screen.getByText(/Image 2 \/ \d+/)).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(screen.getByText(/Image 3 \/ \d+/)).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("Fermer"));
    await waitFor(() => {
      expect(screen.queryByText("Informations")).not.toBeInTheDocument();
    });
  });

  it("pagine les images de la période", async () => {
    renderWithProviders(<GalleryPage />, { route: "/galerie" });

    await screen.findAllByRole("button", { name: /Ouvrir l'image du/ });
    fireEvent.click(screen.getByRole("button", { name: "Suivante" }));

    const pageLabels = await screen.findAllByText(/Page 2 sur/);
    expect(pageLabels.length).toBeGreaterThan(0);
  });
});
