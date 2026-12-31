import { fireEvent, screen, waitFor } from "@testing-library/react";
import type { IncidentPage } from "@camera-ftp/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../test/render";
import { IncidentJournal } from "./IncidentJournal";

const PAGE: IncidentPage = {
  items: [
    {
      id: "RECEPTION-1",
      category: "RECEPTION",
      occurredAt: "2026-12-17T09:00:00.000Z",
      title: "quai3-0001.png",
      detail: "Format refusé · quarantaine : quarantine/quai3-0001.png",
      clientName: "Port SARL",
      cameraName: "Quai 3",
    },
    {
      id: "ARCHIVE-RETENTION_OVERDUE-f1",
      category: "ARCHIVE",
      occurredAt: "2026-12-16T09:00:00.000Z",
      title: "Dossier du 2026-09-01",
      detail: "Fin de conservation dépassée, dossier non supprimé",
      clientName: "Port SARL",
      cameraName: "Quai 3",
    },
  ],
  total: 2,
  page: 1,
  limit: 10,
  counts: { RECEPTION: 1, VIDEO: 0, EXPORT: 0, ARCHIVE: 1, NOTIFICATION: 0 },
};

let paths: string[];
beforeEach(() => {
  paths = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((input: string) => {
      paths.push(String(input));
      return Promise.resolve(
        new Response(JSON.stringify(PAGE), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("IncidentJournal (ADM-04)", () => {
  it("liste les incidents avec type, élément et diagnostic", async () => {
    renderWithProviders(<IncidentJournal />);
    expect(await screen.findByText("quai3-0001.png")).toBeInTheDocument();
    expect(screen.getByText("Fichier refusé")).toBeInTheDocument();
    expect(screen.getByText("Anomalie d'archivage")).toBeInTheDocument();
    expect(screen.getByText(/quarantaine : quarantine\/quai3-0001.png/)).toBeInTheDocument();
    expect(screen.getByText(/1 – 2 sur 2 incidents/)).toBeInTheDocument();
    expect(paths[0]).toMatch(
      /\/admin\/supervision\/incidents\?period=7d&page=1&limit=10&order=desc$/,
    );
  });

  it("trie par date : plus anciens d'abord au clic sur l'en-tête (PH-14)", async () => {
    renderWithProviders(<IncidentJournal />);
    await screen.findByText("quai3-0001.png");
    const header = screen.getByRole("columnheader", { name: /Date/ });
    expect(header).toHaveAttribute("aria-sort", "descending");
    fireEvent.click(screen.getByRole("button", { name: /Date/ }));
    await waitFor(() => expect(paths.some((p) => p.includes("order=asc"))).toBe(true));
    expect(screen.getByRole("columnheader", { name: /Date/ })).toHaveAttribute(
      "aria-sort",
      "ascending",
    );
  });

  it("change de période : nouvelle requête", async () => {
    renderWithProviders(<IncidentJournal />);
    await screen.findByText("quai3-0001.png");
    fireEvent.click(screen.getByRole("radio", { name: "30 jours" }));
    await waitFor(() => expect(paths.some((p) => p.includes("period=30d"))).toBe(true));
  });
});
