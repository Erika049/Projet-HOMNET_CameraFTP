import { screen } from "@testing-library/react";
import type { GlobalSearchResult } from "@camera-ftp/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../test/render";
import { GlobalSearchPage } from "./GlobalSearchPage";

const RESULT: GlobalSearchResult = {
  q: "bona",
  clients: [{ id: "c1", code: "CLI-0001", name: "Bonapriso BTP", login: "bona", status: "ACTIVE" }],
  cameras: [
    {
      id: "k1",
      name: "Grue",
      serialNumber: "SN-42",
      clientName: "Bonapriso BTP",
      status: "ACTIVE",
    },
  ],
  folders: [],
  images: [
    {
      id: "9",
      originalFilename: "bona-0001.jpg",
      capturedAt: "2026-12-01T10:00:00.000Z",
      clientId: "c1",
      clientName: "Bonapriso BTP",
      cameraId: "k1",
      cameraName: "Grue",
    },
  ],
  videos: [],
  requests: [
    {
      id: "r1",
      kind: "EVIDENCE",
      clientName: "Bonapriso BTP",
      cameraName: "Grue",
      status: "ACTIVE",
      receivedAt: "2026-12-02T10:00:00.000Z",
      tab: "pending",
    },
  ],
};

let paths: string[];

beforeEach(() => {
  paths = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((input: string) => {
      paths.push(String(input));
      return Promise.resolve(
        new Response(JSON.stringify(RESULT), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

describe("GlobalSearchPage (ADM-03)", () => {
  it("affiche les résultats groupés avec un lien vers l'écran détaillé", async () => {
    renderWithProviders(<GlobalSearchPage />, { route: "/admin/recherche?q=bona" });
    expect(await screen.findByRole("link", { name: "Bonapriso BTP" })).toHaveAttribute(
      "href",
      "/admin/clients/c1",
    );
    expect(paths[0]).toMatch(/\/admin\/search\?q=bona$/);
    expect(screen.getByRole("link", { name: "Grue" })).toHaveAttribute(
      "href",
      "/admin/cameras?q=SN-42",
    );
    expect(screen.getByRole("link", { name: "bona-0001.jpg" })).toHaveAttribute(
      "href",
      "/admin/archivage?clientId=c1&cameraId=k1",
    );
    expect(
      screen.getByRole("link", { name: "Protection des preuves · Bonapriso BTP" }),
    ).toHaveAttribute("href", "/admin/demandes?tab=pending&id=EVIDENCE-r1");
    expect(screen.getByText("Dossiers (0)")).toBeInTheDocument();
  });

  it("catégorie non autorisée (null) : non affichée", async () => {
    RESULT.requests = null;
    renderWithProviders(<GlobalSearchPage />, { route: "/admin/recherche?q=bona" });
    await screen.findByText("Clients (1)");
    expect(screen.queryByText(/^Demandes/)).not.toBeInTheDocument();
  });

  it("terme trop court : aucune requête, aide affichée", () => {
    renderWithProviders(<GlobalSearchPage />, { route: "/admin/recherche?q=b" });
    expect(screen.getByText(/au moins 2 caractères/)).toBeInTheDocument();
    expect(paths).toHaveLength(0);
  });
});
