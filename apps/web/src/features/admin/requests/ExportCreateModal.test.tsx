import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../test/render";
import { ExportCreateModal } from "./ExportCreateModal";

const ACTIVE = "b4f2c1d8-2f1a-4f6c-9d3e-7a1b2c3d4e5f";
const TERMINATED = "c5a3d2e9-3a2b-4c7d-8e4f-8b2c3d4e5f60";
const CAMERA = "6f1c2a10-0f4a-4d1e-8b37-1a2b3c4d5e02";

let calls: { path: string; method: string; body: unknown }[];
let createStatus: number;

function json(body: unknown, status = 200) {
  return Promise.resolve(
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }),
  );
}

beforeAll(() => {
  if (!("fonts" in document)) {
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: {
        addEventListener: () => {},
        removeEventListener: () => {},
        ready: Promise.resolve(),
      },
    });
  }
});

beforeEach(() => {
  calls = [];
  createStatus = 201;
  vi.stubGlobal(
    "fetch",
    vi.fn((input: string, init?: RequestInit) => {
      const path = String(input);
      const method = init?.method ?? "GET";
      calls.push({ path, method, body: init?.body ? JSON.parse(String(init.body)) : null });
      if (path.includes("/admin/clients")) {
        return json({
          items: [
            { id: ACTIVE, companyName: "Chantier Bonabéri", code: "CLI-0001", status: "ACTIVE" },
            {
              id: TERMINATED,
              companyName: "Ancien client",
              code: "CLI-0002",
              status: "TERMINATED",
            },
          ],
          total: 2,
          page: 1,
          limit: 20,
        });
      }
      if (path.includes("/admin/cameras")) {
        return json({ items: [{ id: CAMERA, name: "Portail" }], total: 1, page: 1, pageSize: 100 });
      }
      if (path.endsWith("/admin/requests/exports") && method === "POST") {
        return createStatus === 201
          ? json({ id: "export-1" }, 201)
          : json(
              {
                code: "EXPORT_WINDOW_CLOSED",
                message:
                  "La fenêtre d'export après résiliation est close depuis le 1 décembre 2026.",
              },
              createStatus,
            );
      }
      return json({});
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function fill(clientLabel: string) {
  fireEvent.click(screen.getByRole("combobox", { name: /Client/ }));
  fireEvent.click(await screen.findByText(clientLabel));
  fireEvent.change(screen.getByLabelText(/^Du/), { target: { value: "2026-12-01" } });
  fireEvent.change(screen.getByLabelText(/^Au/), { target: { value: "2026-12-03" } });
  fireEvent.change(screen.getByRole("textbox", { name: /Motif/ }), {
    target: { value: "Demande du client" },
  });
}

describe("Création d'un export par HOMNET (PC-9)", () => {
  it("propose tous les clients, statut indiqué, et envoie journées complètes (heure de Douala)", async () => {
    const onCreated = vi.fn();
    renderWithProviders(<ExportCreateModal opened onClose={() => {}} onCreated={onCreated} />);
    expect(screen.getByText(/téléchargeable 7 jours/)).toBeInTheDocument();

    await fill("Ancien client · CLI-0002 (résilié)");
    const search = calls.find((c) => c.path.includes("/admin/clients"))!;
    expect(new URL(search.path, "http://x").searchParams.get("status")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Créer l'export" }));

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith("export-1"));
    const sent = calls.find((c) => c.method === "POST")!;
    expect(sent.body).toEqual({
      clientId: TERMINATED,
      cameraId: null,
      from: "2026-12-01T00:00:00+01:00",
      to: "2026-12-03T23:59:59+01:00",
      reason: "Demande du client",
    });
  });

  it("valide le formulaire avant envoi", async () => {
    renderWithProviders(<ExportCreateModal opened onClose={() => {}} onCreated={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Créer l'export" }));
    expect(await screen.findByText("Choisissez le client.")).toBeInTheDocument();

    await fill("Chantier Bonabéri · CLI-0001");
    fireEvent.change(screen.getByLabelText(/^Au/), { target: { value: "2026-11-20" } });
    fireEvent.click(screen.getByRole("button", { name: "Créer l'export" }));
    expect(await screen.findByText("La fin doit suivre le début.")).toBeInTheDocument();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("affiche le refus du serveur (fenêtre close) et reste ouverte", async () => {
    createStatus = 422;
    const onCreated = vi.fn();
    renderWithProviders(<ExportCreateModal opened onClose={() => {}} onCreated={onCreated} />);
    await fill("Ancien client · CLI-0002 (résilié)");
    fireEvent.click(screen.getByRole("button", { name: "Créer l'export" }));

    expect(
      await screen.findByText(/fenêtre d'export après résiliation est close/),
    ).toBeInTheDocument();
    expect(onCreated).not.toHaveBeenCalled();
  });
});
