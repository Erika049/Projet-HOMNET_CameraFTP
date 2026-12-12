import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { mockCameras } from "../../features/portal/mock-data";
import { mockVideos } from "../../features/portal/mock-videos";
import { renderWithProviders } from "../../test/render";
import { NewVideoPage } from "./NewVideoPage";

const seededVideos = [...mockVideos];

function periodRoute(cameraId: string, from: Date, to: Date): string {
  return `/videos/nouvelle?camera=${cameraId}&from=${encodeURIComponent(
    from.toISOString(),
  )}&to=${encodeURIComponent(to.toISOString())}`;
}

function yesterdayPeriod(): { from: Date; to: Date } {
  const from = new Date();
  from.setDate(from.getDate() - 1);
  from.setHours(7, 0, 0, 0);
  const to = new Date(from);
  to.setHours(18, 0, 0, 0);
  return { from, to };
}

afterEach(() => {
  mockVideos.splice(0, mockVideos.length, ...seededVideos);
});

describe("NewVideoPage", () => {
  it("préremplit la période et affiche l'aperçu", async () => {
    const camera = mockCameras[0]!;
    const { from, to } = yesterdayPeriod();

    renderWithProviders(<NewVideoPage />, {
      route: periodRoute(camera.id, from, to),
    });

    expect(await screen.findByText("Paramètres de la vidéo")).toBeInTheDocument();
    expect(await screen.findByDisplayValue(/Entrée –/)).toBeInTheDocument();
    expect(await screen.findByText("60")).toBeInTheDocument();
    expect(screen.getByText("1 sur 2")).toBeInTheDocument();
    expect(screen.getByText("7 sur 50")).toBeInTheDocument();
  });

  it("signale un doublon et permet de générer une nouvelle version", async () => {
    const existing = mockVideos[1]!;

    renderWithProviders(<NewVideoPage />, {
      route: periodRoute(existing.cameraId, new Date(existing.from), new Date(existing.to)),
    });

    expect(await screen.findByText("Une vidéo existe déjà pour cette période")).toBeInTheDocument();
    const submit = screen.getByRole("button", {
      name: "Lancer la génération",
    });
    expect(submit).toBeDisabled();

    fireEvent.click(screen.getByLabelText("Générer une nouvelle version"));

    await waitFor(() => {
      expect(submit).toBeEnabled();
    });
  });

  it("préremplit la régénération depuis la bibliothèque", async () => {
    const existing = mockVideos[1]!;

    renderWithProviders(<NewVideoPage />, {
      route: `${periodRoute(
        existing.cameraId,
        new Date(existing.from),
        new Date(existing.to),
      )}&cadence=25&regenerate=1`,
    });

    expect(await screen.findByText("Une vidéo existe déjà pour cette période")).toBeInTheDocument();
    expect(screen.getByLabelText("Générer une nouvelle version")).toBeChecked();
    expect(screen.getByRole("radio", { name: "25 i/s · fluide" })).toBeChecked();

    const submit = screen.getByRole("button", {
      name: "Lancer la génération",
    });
    await waitFor(() => {
      expect(submit).toBeEnabled();
    });
  });

  it("préremplit une régénération qui traverse minuit", async () => {
    const existing = mockVideos.find((video) => video.id === "video-005")!;

    renderWithProviders(<NewVideoPage />, {
      route: `${periodRoute(existing.cameraId, new Date(existing.from), new Date(existing.to))}&regenerate=1`,
    });

    expect(await screen.findByLabelText(/Heure de début/)).toHaveValue("20:00");
    expect(screen.getByLabelText(/Heure de fin/)).toHaveValue("06:00");
    expect(
      screen.queryByText("L'heure de fin doit être postérieure à l'heure de début."),
    ).not.toBeInTheDocument();
    expect(await screen.findByText("Aucune image disponible")).toBeInTheDocument();
  });

  it("bloque une période sans image", async () => {
    const camera = mockCameras[0]!;
    const from = new Date();
    from.setDate(from.getDate() - 1);
    from.setHours(0, 0, 0, 0);
    const to = new Date(from);
    to.setMinutes(30);

    renderWithProviders(<NewVideoPage />, {
      route: periodRoute(camera.id, from, to),
    });

    expect(await screen.findByText("Aucune image disponible")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Lancer la génération" })).toBeDisabled();
  });

  it("signale les images manquantes sans bloquer la génération", async () => {
    const camera = mockCameras[1]!;
    const from = new Date();
    from.setDate(from.getDate() - 2);
    from.setHours(7, 0, 0, 0);
    const to = new Date(from);
    to.setHours(18, 0, 0, 0);

    renderWithProviders(<NewVideoPage />, {
      route: periodRoute(camera.id, from, to),
    });

    expect(await screen.findByText("Des images manquantes sur cette période")).toBeInTheDocument();
    expect(screen.getByText(/La vidéo sera partielle/)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Lancer la génération" })).toBeEnabled();
    });
  });

  it("crée une demande en attente de génération", async () => {
    const camera = mockCameras[0]!;
    const { from, to } = yesterdayPeriod();

    renderWithProviders(<NewVideoPage />, {
      route: periodRoute(camera.id, from, to),
    });

    expect(await screen.findByText("60")).toBeInTheDocument();
    const submit = screen.getByRole("button", {
      name: "Lancer la génération",
    });
    await waitFor(() => {
      expect(submit).toBeEnabled();
    });
    fireEvent.click(submit);

    expect(await screen.findByText("Votre demande est en attente")).toBeInTheDocument();
    expect(screen.getAllByText("En attente").length).toBeGreaterThan(0);
  });
});
