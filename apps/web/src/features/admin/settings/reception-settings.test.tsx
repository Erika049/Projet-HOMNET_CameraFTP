import type { SettingItem } from "@camera-ftp/shared";
import { Notifications } from "@mantine/notifications";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../test/render";
import { ParametresPage } from "./ParametresPage";

const NOW = "2026-12-15T12:00:00.000Z";
const SETTINGS: SettingItem[] = [
  { key: "platform.name", value: "Camera FTP", description: null, updatedAt: NOW },
  { key: "reception.max_file_size_mb", value: 5, description: null, updatedAt: NOW },
  { key: "reception.allowed_formats", value: ["jpeg", "png"], description: null, updatedAt: NOW },
  { key: "cameras.offline_missed_captures", value: 3, description: null, updatedAt: NOW },
  { key: "cameras.offline_min_minutes", value: 10, description: null, updatedAt: NOW },
];

let calls: { path: string; method: string; body: unknown }[];
let warning: string | undefined;

beforeEach(() => {
  calls = [];
  warning = undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn((input: string, init?: RequestInit) => {
      const path = String(input);
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      calls.push({ path, method, body });
      const key = decodeURIComponent(path.split("/admin/settings/")[1] ?? "");
      const response =
        method === "PATCH"
          ? { key, value: body.value, description: null, updatedAt: NOW, warning }
          : SETTINGS;
      return Promise.resolve(
        new Response(JSON.stringify(response), {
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

async function openReceptionTab() {
  renderWithProviders(
    <>
      <Notifications />
      <ParametresPage />
    </>,
  );
  fireEvent.click(await screen.findByRole("tab", { name: "Réception" }));
  return screen.findByLabelText(/^Taille maximale/);
}

const patches = () => calls.filter((c) => c.method === "PATCH");

describe("Paramètres : réception des images", () => {
  it("affiche la taille et les formats ; JPEG et PNG sont verrouillés", async () => {
    const size = await openReceptionTab();
    expect(size).toHaveValue("5 Mo");
    expect(screen.getByLabelText("JPEG")).toBeChecked();
    expect(screen.getByLabelText("JPEG")).toBeDisabled();
    expect(screen.getByLabelText("PNG")).toBeDisabled();
    expect(screen.getByLabelText("BMP")).not.toBeChecked();
    expect(screen.getByLabelText("WebP")).toBeEnabled();
  });

  it("refuse une taille hors bornes sans rien envoyer", async () => {
    const size = await openReceptionTab();
    fireEvent.change(size, { target: { value: "30" } });
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
    expect(await screen.findByText("20 Mo au plus.")).toBeInTheDocument();
    expect(patches()).toHaveLength(0);
  });

  it("enregistre la taille et WebP, et affiche l'avertissement du serveur", async () => {
    warning = "Taille enregistrée, mais non appliquée à 1 compte(s) caméra.";
    const size = await openReceptionTab();
    fireEvent.change(size, { target: { value: "8" } });
    fireEvent.click(screen.getByLabelText("WebP"));
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));

    await waitFor(() => expect(patches()).toHaveLength(2));
    expect(patches()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: expect.stringMatching(/\/admin\/settings\/reception\.max_file_size_mb$/),
          body: { value: 8 },
        }),
        expect.objectContaining({
          path: expect.stringMatching(/\/admin\/settings\/reception\.allowed_formats$/),
          body: { value: ["jpeg", "png", "webp"] },
        }),
      ]),
    );
    expect((await screen.findAllByText(warning)).length).toBeGreaterThan(0);
  });

  it("règle la détection d'inactivité et refuse un délai hors bornes (CAM-06)", async () => {
    await openReceptionTab();
    const missed = screen.getByLabelText(/^Captures manquées/);
    const minimum = screen.getByLabelText(/^Délai minimal/);
    expect(missed).toHaveValue("3");
    expect(minimum).toHaveValue("10 min");

    fireEvent.change(minimum, { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
    expect(await screen.findByText("Au moins 1 minute.")).toBeInTheDocument();
    expect(patches()).toHaveLength(0);

    fireEvent.change(minimum, { target: { value: "15" } });
    fireEvent.change(missed, { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(patches()).toHaveLength(2));
    expect(patches()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: expect.stringMatching(/cameras\.offline_missed_captures$/),
          body: { value: 5 },
        }),
        expect.objectContaining({
          path: expect.stringMatching(/cameras\.offline_min_minutes$/),
          body: { value: 15 },
        }),
      ]),
    );
  });
});
