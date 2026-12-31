import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockVideos } from "../../features/portal/mock-videos";
import { renderWithProviders } from "../../test/render";
import { VideosPage } from "./VideosPage";

const seededVideos = [...mockVideos];

afterEach(() => {
  vi.useRealTimers();
  mockVideos.splice(0, mockVideos.length, ...seededVideos);
});

describe("VideosPage", () => {
  it("passe seule de « En cours » à terminée, sans recharger la page", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const template = mockVideos[1]!;
    const live = {
      ...template,
      id: "video-suivie",
      name: "Génération suivie",
      status: "PROCESSING" as const,
      progressPercent: 40,
      sizeBytes: null,
      videoUrl: null,
      warning: null,
    };
    mockVideos.unshift(live);

    renderWithProviders(<VideosPage />, { route: "/videos" });
    expect(await screen.findByText("En cours · 40 %")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Télécharger Génération suivie" })).toBeNull();

    // Le serveur termine la génération : la liste se met à jour au rafraîchissement suivant.
    mockVideos[0] = {
      ...live,
      status: "COMPLETED",
      progressPercent: 100,
      sizeBytes: 1_000_000,
      videoUrl: "/demo-timelapse.mp4",
    };
    await vi.advanceTimersByTimeAsync(6_000);

    expect(
      await screen.findByRole("button", { name: "Télécharger Génération suivie" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("En cours · 40 %")).toBeNull();
  });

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

  it("finalise une génération simulée pour la rendre téléchargeable", async () => {
    const template = mockVideos[1]!;
    mockVideos.unshift({
      ...template,
      id: `video-${Date.now()}`,
      name: "Génération simulée",
      status: "PENDING",
      createdAt: new Date().toISOString(),
      progressPercent: 0,
      sizeBytes: null,
      videoUrl: null,
      warning: null,
    });

    renderWithProviders(<VideosPage />, { route: "/videos" });

    expect(
      await screen.findByRole("button", { name: "Télécharger Génération simulée" }),
    ).toBeInTheDocument();
  });

  it("lit une vidéo terminée et prépare son téléchargement", async () => {
    renderWithProviders(<VideosPage />, { route: "/videos" });

    await screen.findByText("Grue – hier");
    fireEvent.click(screen.getByRole("button", { name: "Lire Grue – hier" }));

    const dialog = await screen.findByRole("dialog");
    expect(dialog.querySelector("video")).toHaveAttribute("src", "/demo-timelapse.mp4");

    fireEvent.click(screen.getByRole("button", { name: "Télécharger la vidéo" }));

    expect(
      await screen.findByText("Le téléchargement de « Grue – hier » a été préparé."),
    ).toBeInTheDocument();
  });

  it("prépare la régénération avec la caméra, la période et la cadence", async () => {
    renderWithProviders(<VideosPage />, { route: "/videos" });

    await screen.findByText("Grue – hier");
    const regenerate = screen.getByRole("link", { name: "Régénérer Grue – hier" });
    const href = regenerate.getAttribute("href");

    expect(href).toContain("/videos/nouvelle?");
    expect(href).toContain("camera=");
    expect(href).toContain("cadence=15");
    expect(href).toContain("regenerate=1");
    expect(screen.getByRole("link", { name: "Réessayer Entrepôt – nuit du 25" })).toHaveAttribute(
      "href",
      expect.stringContaining("regenerate=1"),
    );
  });

  it("supprime une vidéo sans toucher aux images originales", async () => {
    renderWithProviders(<VideosPage />, { route: "/videos" });

    await screen.findByText("Grue – hier");
    fireEvent.click(screen.getByRole("button", { name: "Supprimer Grue – hier" }));

    expect(await screen.findByText("Supprimer cette vidéo ?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Supprimer" }));

    expect(
      await screen.findByText("La vidéo a été supprimée. Les images originales sont conservées."),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByText("Grue – hier")).not.toBeInTheDocument();
    });
    expect(mockVideos.some((video) => video.id === "video-002")).toBe(false);
  });
});
