import { fireEvent, screen, waitFor } from "@testing-library/react";
import type { DemandeItem } from "@camera-ftp/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../test/render";
import { EvidenceActions } from "./EvidenceActions";

const ID = "6f1c2a10-0f4a-4d1e-8b37-1a2b3c4d5e09";

function item(over: Partial<DemandeItem> = {}, evidence: Partial<DemandeItem["evidence"]> = {}) {
  return {
    id: ID,
    kind: "EVIDENCE",
    clientId: "c1",
    clientName: "Chantier SARL",
    cameraId: "cam",
    cameraName: "Portail",
    scopeLabel: "Portail",
    periodStart: new Date().toISOString(),
    periodEnd: new Date().toISOString(),
    receivedAt: new Date().toISOString(),
    status: "REQUESTED",
    detailLines: [],
    incidentReference: null,
    reason: "Vol",
    evidence: {
      protectedUntil: null,
      isPaid: false,
      renewalRequested: false,
      renewalCount: 0,
      validatedBy: null,
      liftedAt: null,
      ...evidence,
    },
    ...over,
  } as DemandeItem;
}

let calls: { path: string; body: unknown }[];

beforeEach(() => {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((input: string, init?: RequestInit) => {
      calls.push({ path: String(input), body: init?.body ? JSON.parse(String(init.body)) : null });
      return Promise.resolve(new Response(null, { status: 200 }));
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

describe("EvidenceActions (CON-06, PC-8)", () => {
  it("validation : durée obligatoire, paiement coché ou provisoire", async () => {
    const onDone = vi.fn();
    renderWithProviders(<EvidenceActions item={item()} onDone={onDone} />);
    const validate = screen.getByRole("button", { name: "Valider la protection" });
    expect(validate).toBeDisabled();
    expect(screen.getByRole("button", { name: "Refuser" })).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/Durée de protection/), { target: { value: "0" } });
    expect(validate).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Durée de protection/), { target: { value: "60" } });
    fireEvent.click(screen.getByLabelText("Paiement reçu"));
    fireEvent.click(validate);

    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(calls[0]).toEqual({
      path: expect.stringMatching(new RegExp(`/admin/requests/evidence/${ID}/validate$`)),
      body: { durationDays: 60, paid: true },
    });
  });

  it("refus d'une demande avec motif", async () => {
    const onDone = vi.fn();
    renderWithProviders(<EvidenceActions item={item()} onDone={onDone} />);
    fireEvent.change(screen.getByLabelText("Motif en cas de refus"), {
      target: { value: "Hors période" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Refuser" }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(calls[0]?.path).toMatch(/\/reject$/);
    expect(calls[0]?.body).toEqual({ reason: "Hors période" });
  });

  it("renouvellement demandé : prolongation acceptée", async () => {
    const onDone = vi.fn();
    renderWithProviders(
      <EvidenceActions
        item={item({ status: "ACTIVE" }, { renewalRequested: true, isPaid: true })}
        onDone={onDone}
      />,
    );
    expect(screen.queryByRole("button", { name: "Marquer payée" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Prolongation/), { target: { value: "30" } });
    fireEvent.click(screen.getByRole("button", { name: "Accepter le renouvellement" }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(calls[0]?.path).toMatch(/\/renewal\/approve$/);
    expect(calls[0]?.body).toEqual({ durationDays: 30 });
  });

  it("protection active provisoire : paiement enregistré, levée motivée", async () => {
    const onDone = vi.fn();
    renderWithProviders(<EvidenceActions item={item({ status: "ACTIVE" })} onDone={onDone} />);
    expect(screen.queryByRole("button", { name: "Valider la protection" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Marquer payée" }));
    await waitFor(() => expect(calls[0]?.path).toMatch(/\/paid$/));

    fireEvent.click(screen.getByRole("button", { name: "Lever la protection" }));
    const confirm = screen.getByRole("button", { name: "Confirmer la levée" });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Motif de levée/), {
      target: { value: "Paiement non reçu" },
    });
    fireEvent.click(confirm);
    await waitFor(() => expect(calls.some((c) => /\/lift$/.test(c.path))).toBe(true));
    expect(calls.find((c) => /\/lift$/.test(c.path))?.body).toEqual({
      reason: "Paiement non reçu",
    });
  });

  it("protection terminée : aucune action", () => {
    renderWithProviders(<EvidenceActions item={item({ status: "LIFTED" })} onDone={vi.fn()} />);
    expect(screen.getByText("Demande déjà traitée.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
