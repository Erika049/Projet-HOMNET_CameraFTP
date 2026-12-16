import type { CameraItem, CameraOwnershipTransferResult } from "@camera-ftp/shared";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../test/render";
import { TransferOwnershipModal } from "./TransferOwnershipModal";

const CAMERA_ID = "6f1c2a10-0f4a-4d1e-8b37-1a2b3c4d5e02";
const OLD_CLIENT = "b4f2c1d8-2f1a-4f6c-9d3e-7a1b2c3d4e5f";
const NEW_CLIENT = "c5a3d2e9-3a2b-4c7d-8e4f-8b2c3d4e5f60";

const CAMERA = {
  id: CAMERA_ID,
  clientId: OLD_CLIENT,
  clientName: "Ancien client",
  name: "Portail",
  serialNumber: "SN-001",
  status: "ACTIVE",
} as CameraItem;

const RESULT = {
  camera: { ...CAMERA, clientId: NEW_CLIENT, clientName: "Nouveau client", status: "PENDING" },
  transfer: { id: "t-2", toClientName: "Nouveau client" },
  transferAccount: { username: "camabc", password: "nouveau", homeDir: "/c" },
} as CameraOwnershipTransferResult;

let calls: { path: string; method: string; body: unknown }[];
let transferStatus: number;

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
  transferStatus = 200;
  vi.stubGlobal(
    "fetch",
    vi.fn((input: string, init?: RequestInit) => {
      const path = String(input);
      const method = init?.method ?? "GET";
      calls.push({ path, method, body: init?.body ? JSON.parse(String(init.body)) : null });
      if (path.includes("/admin/clients")) {
        return json({
          items: [
            { id: OLD_CLIENT, companyName: "Ancien client", code: "CLI-0001" },
            { id: NEW_CLIENT, companyName: "Nouveau client", code: "CLI-0002" },
          ],
          total: 2,
          page: 1,
          limit: 20,
        });
      }
      if (path.endsWith("/ownership-transfers")) {
        return json([
          {
            id: "t-1",
            fromClientName: null,
            toClientName: "Ancien client",
            performedByName: "Erika",
            transferredAt: "2026-11-01T10:00:00.000Z",
            oldImagesDeleteAt: "2026-12-01T10:00:00.000Z",
            note: null,
          },
        ]);
      }
      if (path.endsWith("/ownership-transfer")) {
        return transferStatus === 200
          ? json(RESULT)
          : json(
              {
                code: "CAMERA_TRANSFER_ACCOUNT_SYNC_FAILED",
                message: "Le compte de transfert de la caméra n’a pas pu être renouvelé.",
              },
              transferStatus,
            );
      }
      return json({});
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function chooseNewClient() {
  fireEvent.click(screen.getByRole("combobox", { name: /Nouveau client/ }));
  fireEvent.click(await screen.findByText("Nouveau client · CLI-0002"));
}

describe("Transfert de propriété d'une caméra (CAM-07)", () => {
  it("affiche les conséquences, l'historique, et ne propose pas le propriétaire actuel", async () => {
    renderWithProviders(
      <TransferOwnershipModal camera={CAMERA} onClose={() => {}} onTransferred={() => {}} />,
    );
    expect(screen.getByText(/ne verra aucune image reçue avant le transfert/)).toBeInTheDocument();
    expect(screen.getByText(/pendant 30 jours/)).toBeInTheDocument();
    expect(screen.getByText(/mot de passe FTP de la caméra est régénéré/)).toBeInTheDocument();
    expect(await screen.findByText(/aucun client → Ancien client · par Erika/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("combobox", { name: /Nouveau client/ }));
    expect(await screen.findByText("Nouveau client · CLI-0002")).toBeInTheDocument();
    expect(screen.queryByText("Ancien client · CLI-0001")).not.toBeInTheDocument();
    // Seuls les clients actifs sont proposés.
    const search = calls.find((c) => c.path.includes("/admin/clients"))!;
    expect(new URL(search.path, "http://x").searchParams.get("status")).toBe("ACTIVE");
  });

  it("exige le client et la confirmation, puis envoie le transfert", async () => {
    const onTransferred = vi.fn();
    renderWithProviders(
      <TransferOwnershipModal camera={CAMERA} onClose={() => {}} onTransferred={onTransferred} />,
    );
    const submit = screen.getByRole("button", { name: "Transférer" });
    expect(submit).toBeDisabled();

    await chooseNewClient();
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox", { name: /Motif/ }), {
      target: { value: "  Vente du site  " },
    });
    fireEvent.click(
      screen.getByRole("checkbox", { name: /Je confirme le transfert de « Portail »/ }),
    );
    expect(submit).toBeEnabled();
    fireEvent.click(submit);

    await waitFor(() => expect(onTransferred).toHaveBeenCalledWith(RESULT));
    const sent = calls.find((c) => c.method === "POST")!;
    expect(sent.path).toContain(`/admin/cameras/${CAMERA_ID}/ownership-transfer`);
    expect(sent.body).toEqual({ toClientId: NEW_CLIENT, note: "Vente du site", confirm: true });
  });

  it("affiche l'erreur du serveur et reste ouverte", async () => {
    transferStatus = 503;
    const onTransferred = vi.fn();
    renderWithProviders(
      <TransferOwnershipModal camera={CAMERA} onClose={() => {}} onTransferred={onTransferred} />,
    );
    await chooseNewClient();
    fireEvent.click(screen.getByRole("checkbox", { name: /Je confirme/ }));
    fireEvent.click(screen.getByRole("button", { name: "Transférer" }));

    expect(await screen.findByText(/n’a pas pu être renouvelé/)).toBeInTheDocument();
    expect(onTransferred).not.toHaveBeenCalled();
  });

  it("annonce qu'une caméra suspendue le reste", () => {
    renderWithProviders(
      <TransferOwnershipModal
        camera={{ ...CAMERA, status: "SUSPENDED" }}
        onClose={() => {}}
        onTransferred={() => {}}
      />,
    );
    expect(screen.getByText("La caméra reste suspendue.")).toBeInTheDocument();
  });
});
