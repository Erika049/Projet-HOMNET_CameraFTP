import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { mockExports, mockProtections } from "../../features/portal/mock-exports";
import { renderWithProviders } from "../../test/render";
import { ExportsPage } from "./ExportsPage";

const seededExports = [...mockExports];
const seededProtections = [...mockProtections];

afterEach(() => {
  mockExports.splice(0, mockExports.length, ...seededExports);
  mockProtections.splice(0, mockProtections.length, ...seededProtections);
});

describe("ExportsPage", () => {
  it("affiche les demandes d'export et de protection", async () => {
    renderWithProviders(<ExportsPage />, { route: "/exports" });

    expect(await screen.findByText("Exports et protection des preuves")).toBeInTheDocument();
    expect(screen.getAllByText("Export").length).toBeGreaterThan(0);
    expect(screen.getByText("Protection")).toBeInTheDocument();
    expect(screen.getByText(/PV-2026-118/)).toBeInTheDocument();
    expect(screen.getByText(/ZIP · 3,2 Go/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Renouveler" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Protection des preuves" }));
    expect(await screen.findByText("Nouvelle protection de preuves")).toBeInTheDocument();
  });

  it("trie les demandes par caméra au clic sur l'en-tête (PH-14)", async () => {
    renderWithProviders(<ExportsPage />, { route: "/exports" });
    await screen.findByText("Exports et protection des preuves");
    const cameraColumn = () =>
      screen
        .getAllByRole("row")
        .slice(1)
        // Nom de la caméra seul (la référence de la demande s'affiche dessous).
        .map((row) => within(row).getAllByRole("cell")[1]?.firstElementChild?.textContent ?? "");
    const collator = new Intl.Collator("fr", { numeric: true, sensitivity: "base" });

    fireEvent.click(screen.getByRole("button", { name: /Caméra/ }));
    await waitFor(() =>
      expect(screen.getByRole("columnheader", { name: /Caméra/ })).toHaveAttribute(
        "aria-sort",
        "ascending",
      ),
    );
    const ascending = cameraColumn();
    expect(ascending).toEqual([...ascending].sort(collator.compare));

    fireEvent.click(screen.getByRole("button", { name: /Caméra/ }));
    const descending = cameraColumn();
    expect(descending).toEqual([...ascending].sort((a, b) => collator.compare(b, a)));
    expect(descending[0]).not.toBe(ascending[0]);
  });

  it("crée une demande d'export", async () => {
    renderWithProviders(<ExportsPage />, { route: "/exports" });

    await screen.findByText("Mes demandes");
    fireEvent.change(screen.getByLabelText(/Motif/), {
      target: { value: "Litige livraison" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Envoyer la demande" }));

    expect(await screen.findByText(/Votre demande d'export a été enregistrée/)).toBeInTheDocument();
    await waitFor(() => {
      expect(mockExports.length).toBe(seededExports.length + 1);
    });
  });

  it("demande le renouvellement d'une protection active", async () => {
    renderWithProviders(<ExportsPage />, { route: "/exports" });

    await screen.findByText(/PV-2026-118/);
    fireEvent.click(screen.getByRole("button", { name: "Renouveler" }));

    expect(
      await screen.findByText("Votre demande de renouvellement a été enregistrée."),
    ).toBeInTheDocument();
    expect(await screen.findByText("Renouvellement demandé")).toBeInTheDocument();
  });

  it("télécharge un export prêt", async () => {
    renderWithProviders(<ExportsPage />, { route: "/exports" });

    await screen.findByText(/EXP-2026-092/);
    fireEvent.click(screen.getByRole("button", { name: "Télécharger" }));

    expect(
      await screen.findByText("Le téléchargement de l'export EXP-2026-092 a été préparé."),
    ).toBeInTheDocument();
  });

  it("crée une demande de protection des preuves", async () => {
    renderWithProviders(<ExportsPage />, { route: "/exports" });

    await screen.findByText("Mes demandes");
    fireEvent.click(screen.getByRole("tab", { name: "Protection des preuves" }));
    expect(await screen.findByText("Nouvelle protection de preuves")).toBeInTheDocument();

    const panel = screen.getByRole("tabpanel", { name: "Protection des preuves" });
    fireEvent.change(within(panel).getByLabelText(/Motif/), {
      target: { value: "Procédure contentieuse" },
    });
    fireEvent.click(within(panel).getByRole("button", { name: "Envoyer la demande" }));

    expect(
      await screen.findByText(/Votre demande de protection a été enregistrée/),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(mockProtections.length).toBe(seededProtections.length + 1);
    });
  });
});
