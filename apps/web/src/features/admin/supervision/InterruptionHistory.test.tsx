import type { CameraInterruption, CameraInterruptionPage } from "@camera-ftp/shared";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../test/render";
import {
  InterruptionHistory,
  interruptionDuration,
  missedImagesLabel,
} from "./InterruptionHistory";

const CAMERA_ID = "11111111-1111-4111-8111-111111111111";

function interruption(over: Partial<CameraInterruption> = {}): CameraInterruption {
  return {
    id: "1",
    cameraId: CAMERA_ID,
    cameraName: "Quai 2",
    clientName: "Douala Logistique",
    startedAt: "2026-12-16T08:00:00.000Z",
    endedAt: "2026-12-16T10:14:00.000Z",
    ongoing: false,
    endReason: "Reprise des images",
    captureIntervalSeconds: 60,
    estimatedMissedImages: 133,
    ...over,
  };
}

let page: CameraInterruptionPage;
let paths: string[];

beforeEach(() => {
  paths = [];
  page = { items: [], total: 0, page: 1, limit: 10 };
  vi.stubGlobal(
    "fetch",
    vi.fn((input: string) => {
      const path = String(input);
      paths.push(path);
      const body = path.includes("/admin/cameras")
        ? {
            items: [{ id: CAMERA_ID, name: "Quai 2", clientName: "Douala Logistique" }],
            total: 1,
            page: 1,
            pageSize: 20,
          }
        : page;
      return Promise.resolve(
        new Response(JSON.stringify(body), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const historyCalls = () =>
  paths
    .filter((p) => p.includes("/admin/supervision/interruptions"))
    .map((p) => new URL(p, "http://x"));

describe("Historique des interruptions (CAM-08)", () => {
  it("affiche chaque interruption : caméra, début, fin et motif, durée, état", async () => {
    page = {
      items: [
        interruption(),
        interruption({
          id: "camera:2",
          cameraName: "Parking",
          clientName: null,
          endedAt: null,
          ongoing: true,
          endReason: null,
          captureIntervalSeconds: 1,
          estimatedMissedImages: 1500,
        }),
      ],
      total: 2,
      page: 1,
      limit: 10,
    };
    renderWithProviders(<InterruptionHistory />);

    expect(await screen.findByText("Quai 2")).toBeInTheDocument();
    expect(screen.getByText("Douala Logistique")).toBeInTheDocument();
    expect(screen.getByText("Reprise des images")).toBeInTheDocument();
    expect(screen.getByText("2 h 14")).toBeInTheDocument();
    expect(screen.getByText("Terminée")).toBeInTheDocument();
    expect(screen.getByText("Images manquées")).toBeInTheDocument();
    expect(screen.getByText("≈ 133")).toBeInTheDocument();
    expect(screen.getByText("1 image / 60 s")).toBeInTheDocument();
    expect(screen.getByText("1 image / s")).toBeInTheDocument();
    expect(screen.getByText("Parking")).toBeInTheDocument();
    expect(screen.getByText("Sans client")).toBeInTheDocument();
    expect(screen.getByText("En cours")).toBeInTheDocument();
    expect(screen.getByText("1 – 2 sur 2 interruptions")).toBeInTheDocument();

    // Période par défaut : 7 jours, première page.
    const first = historyCalls()[0]!;
    expect(first.searchParams.get("period")).toBe("7d");
    expect(first.searchParams.get("page")).toBe("1");
    expect(first.searchParams.has("cameraId")).toBe(false);
  });

  it("change de période et revient à la première page", async () => {
    renderWithProviders(<InterruptionHistory />);
    expect(await screen.findByText("Aucune interruption sur cette période.")).toBeInTheDocument();

    fireEvent.click(screen.getByText("30 jours"));
    await waitFor(() =>
      expect(historyCalls().some((u) => u.searchParams.get("period") === "30d")).toBe(true),
    );
  });

  it("filtre sur une caméra choisie dans la liste", async () => {
    renderWithProviders(<InterruptionHistory />);
    // Les caméras proposées viennent de la recherche côté serveur.
    await waitFor(() => expect(paths.some((p) => p.includes("/admin/cameras"))).toBe(true));
    fireEvent.click(screen.getByRole("combobox", { name: "Filtrer par caméra" }));
    fireEvent.click(await screen.findByText("Quai 2 · Douala Logistique"));

    await waitFor(() =>
      expect(historyCalls().some((u) => u.searchParams.get("cameraId") === CAMERA_ID)).toBe(true),
    );
  });

  it("signale un échec de chargement", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          new Response(JSON.stringify({ code: "INTERNAL", message: "x" }), {
            status: 500,
            headers: { "content-type": "application/json" },
          }),
        ),
      ),
    );
    renderWithProviders(<InterruptionHistory />);
    expect(
      await screen.findByText(/n'a pas pu être chargé/, {}, { timeout: 5_000 }),
    ).toBeInTheDocument();
  });
});

describe("interruptionDuration", () => {
  it("terminée : de la dernière image à la reprise ; en cours : jusqu'à maintenant", () => {
    expect(interruptionDuration(interruption())).toBe("2 h 14");
    const now = new Date("2026-12-16T08:45:00.000Z");
    expect(interruptionDuration(interruption({ endedAt: null, ongoing: true }), now)).toBe(
      "45 min",
    );
    expect(interruptionDuration(interruption({ endedAt: null, ongoing: false }))).toBe("-");
  });
});

describe("missedImagesLabel (CAM-12)", () => {
  it("affiche l'estimation, séparée par milliers, ou un tiret si la fin manque", () => {
    expect(missedImagesLabel(interruption({ estimatedMissedImages: 0 }))).toBe("≈ 0");
    expect(missedImagesLabel(interruption({ estimatedMissedImages: 1500 }))).toMatch(/^≈ 1\s500$/);
    expect(missedImagesLabel(interruption({ estimatedMissedImages: null }))).toBe("-");
  });
});
