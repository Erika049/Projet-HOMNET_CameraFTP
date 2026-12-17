import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { toDateInputValue } from "../../features/portal/periods";
import { renderWithProviders } from "../../test/render";
import { GalleryPage, unavailableDaysLabel } from "./GalleryPage";

describe("GalleryPage", () => {
  it("affiche la galerie et ouvre la visionneuse", async () => {
    renderWithProviders(<GalleryPage />, { route: "/galerie" });

    expect(await screen.findByText(/Chantier Bonapriso – Entrée/)).toBeInTheDocument();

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

    fireEvent.click(screen.getByRole("button", { name: "Télécharger l'original" }));
    expect(await screen.findByText(/Téléchargement préparé/)).toBeInTheDocument();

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

  it("sélectionne la page et prépare le téléchargement groupé", async () => {
    renderWithProviders(<GalleryPage />, { route: "/galerie" });

    await screen.findAllByRole("checkbox", {
      name: /Sélectionner l'image du/,
    });
    fireEvent.click(screen.getByRole("button", { name: "Sélectionner cette page" }));

    expect(await screen.findByText("24 / 50 sélectionnées")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Télécharger (24)" }));
    expect(
      await screen.findByText("Le téléchargement de 24 images a été préparé."),
    ).toBeInTheDocument();
  });

  it("signale une date de fin postérieure à aujourd'hui", async () => {
    renderWithProviders(<GalleryPage />, { route: "/galerie" });

    await screen.findAllByRole("button", { name: /Ouvrir l'image du/ });
    fireEvent.click(screen.getByRole("radio", { name: "Personnalisée" }));

    const tomorrow = toDateInputValue(new Date(Date.now() + 86_400_000));
    fireEvent.change(screen.getByLabelText("Au"), {
      target: { value: tomorrow },
    });

    expect(
      await screen.findByText("La date de fin ne peut pas dépasser aujourd'hui."),
    ).toBeInTheDocument();
  });

  it("n'affiche le raccourci timelapse que pour une période d'un jour", async () => {
    renderWithProviders(<GalleryPage />, { route: "/galerie" });

    await screen.findAllByRole("button", { name: /Ouvrir l'image du/ });
    expect(screen.getByRole("link", { name: "Timelapse de cette période" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "7 jours" }));

    await waitFor(() => {
      expect(
        screen.queryByRole("link", { name: "Timelapse de cette période" }),
      ).not.toBeInTheDocument();
    });
  });
});

describe("unavailableDaysLabel (CON-02)", () => {
  it("liste les jours indisponibles, au-delà de 10 en résumé", () => {
    expect(unavailableDaysLabel(["2026-12-16"])).toBe("16/12/2026");
    expect(unavailableDaysLabel(["2026-12-16", "2026-12-17"])).toBe("16/12/2026, 17/12/2026");
    const days = Array.from({ length: 12 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`);
    expect(unavailableDaysLabel(days)).toMatch(/^01\/12\/2026, .*10\/12\/2026 et 2 autres jours$/);
    expect(unavailableDaysLabel([...days.slice(0, 11)])).toMatch(/et 1 autre jour$/);
  });
});
