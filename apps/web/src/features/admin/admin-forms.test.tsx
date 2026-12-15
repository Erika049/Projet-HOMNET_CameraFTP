import type { SessionUser } from "@camera-ftp/shared";
import { fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/render";
import { CamerasPage } from "./cameras/CamerasPage";
import { OffersPage } from "./offers/OffersPage";

const EMPTY_PAGE = { items: [], total: 0, page: 1, pageSize: 20 };

const ADMIN: SessionUser = {
  id: "3f8a1c2e-5b6d-4e7f-8a9b-0c1d2e3f4a5b",
  login: "admin",
  displayName: "Administrateur",
  role: "SUPER_ADMIN",
  permissions: [],
  clientId: null,
  clientName: null,
  mustChangePassword: false,
};

/** API simulée : un administrateur connecté et des listes vides. */
beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn((input: string) => {
      const path = String(input);
      const body = path.endsWith("/auth/me")
        ? ADMIN
        : path.includes("/admin/plans")
          ? []
          : EMPTY_PAGE;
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

/**
 * Régression : lire `event.currentTarget` dans un updater `setState((prev) => …)` le lit après
 * l'événement, quand il vaut `null` ; la page plantait (écran blanc) dès la première frappe.
 */
describe("saisie dans les formulaires de la console", () => {
  it("garde la saisie du formulaire « Nouvelle caméra »", async () => {
    renderWithProviders(<CamerasPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Nouvelle caméra/ }));

    const fields: [RegExp, string][] = [
      [/Nom de la caméra/, "Hikvision test bureau"],
      [/Numéro de série/, "DS-2CD2135F-IS20151130"],
      [/^Modèle/, "DS-2CD2135F-IS"],
      [/Emplacement/, "Bureau"],
    ];
    for (const [label, value] of fields) {
      const input = await screen.findByLabelText(label);
      fireEvent.change(input, { target: { value } });
      expect(input).toHaveValue(value);
    }
  });

  it("garde la saisie du formulaire « Nouvelle offre »", async () => {
    renderWithProviders(<OffersPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Nouvelle offre/ }));

    const code = await screen.findByLabelText(/Code de l'offre/);
    fireEvent.change(code, { target: { value: "premium" } });
    expect(code).toHaveValue("PREMIUM");

    const name = screen.getByLabelText(/Nom de l'offre/);
    fireEvent.change(name, { target: { value: "Premium" } });
    expect(name).toHaveValue("Premium");

    const description = screen.getByLabelText(/^Description/);
    fireEvent.change(description, { target: { value: "Offre test" } });
    expect(description).toHaveValue("Offre test");

    const custom = screen.getByLabelText(/Offre sur devis/);
    fireEvent.click(custom);
    expect(custom).toBeChecked();
  });
});
