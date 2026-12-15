import type { ClientDetail, ClientSubscription, PlanSummary } from "@camera-ftp/shared";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../test/render";
import { ClientCreateModal } from "./ClientCreateModal";
import { SubscriptionPanel } from "./SubscriptionPanel";

const DAY_MS = 86_400_000;

function plan(id: string, name: string, over: Partial<PlanSummary> = {}): PlanSummary {
  return {
    id,
    code: name.toUpperCase(),
    name,
    description: null,
    isActive: true,
    isCustom: false,
    maxCameras: 4,
    minCaptureIntervalSec: 3,
    maxImageWidth: 640,
    maxImageHeight: 480,
    retentionDays: 7,
    extendedRetentionDays: 0,
    storageQuotaBytes: null,
    maxConcurrentVideoJobs: 1,
    maxVideoPeriodHours: 12,
    maxStoredVideos: null,
    maxExportsPerMonth: null,
    supportChannels: ["EMAIL"],
    validityDays: 365,
    clientCount: 0,
    ...over,
  };
}
const STANDARD = plan("11111111-1111-4111-8111-111111111111", "Standard");
const PREMIUM = plan("22222222-2222-4222-8222-222222222222", "Premium", {
  maxCameras: 10,
  extendedRetentionDays: 30,
});
const RETIRED = plan("33333333-3333-4333-8333-333333333333", "Ancienne", { isActive: false });

function subscription(over: Partial<ClientSubscription> = {}): ClientSubscription {
  return {
    id: "sub-1",
    planId: PREMIUM.id,
    planCode: "PREMIUM",
    planName: "Premium",
    status: "ACTIVE",
    startsAt: new Date(Date.now() - 30 * DAY_MS).toISOString(),
    endsAt: new Date(Date.now() + 335 * DAY_MS).toISOString(),
    ended: false,
    history: [
      {
        id: "h-1",
        kind: "ASSIGNED",
        fromPlanName: null,
        toPlanName: "Premium",
        effectiveAt: new Date(Date.now() - 30 * DAY_MS).toISOString(),
        reason: null,
        changedBy: "Admin HOMNET",
      },
    ],
    ...over,
  };
}

function client(sub: ClientSubscription | null): ClientDetail {
  return {
    id: "c0ffee00-0000-4000-8000-000000000001",
    code: "CLI-0002",
    login: "erika.test",
    companyName: "Erika Test",
    contactName: null,
    email: "erika@test.cm",
    phone: "+237699000021",
    status: "ACTIVE",
    createdAt: new Date().toISOString(),
    accessEndsAt: null,
    address: null,
    adminComment: null,
    disabledAt: null,
    disabledReason: null,
    terminationRequestedAt: null,
    terminationReason: null,
    exportEndsAt: null,
    terminatedAt: null,
    storagePrefix: "clients/erika.test/",
    account: null,
    subscription: sub,
  } as ClientDetail;
}

/** Le champ Offre est désactivé tant que la liste des offres charge. */
async function offerInput() {
  const input = screen.getByLabelText(/^Offre/, { selector: "input" });
  await waitFor(() => expect(input).not.toHaveAttribute("data-disabled"));
  return input;
}

let calls: { path: string; method: string; body: unknown }[];

// jsdom n'implémente pas document.fonts, utilisé par le Textarea « autosize » de Mantine.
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
  vi.stubGlobal(
    "fetch",
    vi.fn((input: string, init?: RequestInit) => {
      const path = String(input);
      const method = init?.method ?? "GET";
      calls.push({ path, method, body: init?.body ? JSON.parse(String(init.body)) : null });
      const body = path.includes("/admin/plans")
        ? [STANDARD, PREMIUM, RETIRED]
        : client(subscription({ planId: STANDARD.id, planName: "Standard" }));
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

describe("Nouveau client : offre obligatoire", () => {
  it("refuse l'envoi sans offre et ne propose que les offres actives", async () => {
    renderWithProviders(<ClientCreateModal opened onClose={() => {}} onCreated={() => {}} />);
    fireEvent.change(screen.getByLabelText(/Raison sociale/), { target: { value: "Erika Test" } });
    fireEvent.change(screen.getByLabelText(/^E-mail/), { target: { value: "erika@test.cm" } });
    fireEvent.change(screen.getByLabelText(/Téléphone WhatsApp/), {
      target: { value: "+237 6 99 00 00 21" },
    });
    fireEvent.change(screen.getByLabelText(/Identifiant de connexion/), {
      target: { value: "erika.test" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Créer le client" }));

    expect(await screen.findByText("Choisissez une offre.")).toBeInTheDocument();
    expect(calls.some((c) => c.method === "POST")).toBe(false);

    fireEvent.click(await offerInput());
    expect(await screen.findByText(/Premium \(10 caméras · 365 jours\)/)).toBeInTheDocument();
    expect(screen.queryByText(/Ancienne/)).not.toBeInTheDocument();
  });
});

describe("Fiche client : abonnement", () => {
  it("affiche l'offre, l'échéance et l'historique ; le support ne voit aucune action", async () => {
    renderWithProviders(<SubscriptionPanel client={client(subscription())} canManage={false} />);
    expect(screen.getByText("Premium", { selector: "p" })).toBeInTheDocument();
    expect(screen.getByText("Actif")).toBeInTheDocument();
    expect(screen.getByText(/Attribution · Premium/)).toBeInTheDocument();
    expect(screen.getByText(/par Admin HOMNET/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("change d'offre avec un motif, signale la baisse de gamme et envoie la demande", async () => {
    renderWithProviders(<SubscriptionPanel client={client(subscription())} canManage />);
    fireEvent.click(screen.getByRole("button", { name: "Changer d'offre" }));

    const dialog = await screen.findByRole("dialog");
    fireEvent.click(await offerInput());
    fireEvent.click(await screen.findByText(/^Standard \(/));
    expect(
      await screen.findByText("La durée de conservation des images passe de 37 à 7 jours."),
    ).toBeInTheDocument();
    const submit = within(dialog).getByRole("button", { name: "Changer d'offre" });
    expect(submit).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/Motif/), { target: { value: "Demande du client" } });
    fireEvent.click(submit);

    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    const post = calls.find((c) => c.method === "POST");
    expect(post?.path).toMatch(/\/admin\/clients\/.+\/subscription\/change$/);
    expect(post?.body).toEqual({ planId: STANDARD.id, reason: "Demande du client" });
  });

  it("échéance passée : seul « Renouveler » est proposé, avec choix de l'offre", async () => {
    const ended = subscription({
      endsAt: new Date(Date.now() - DAY_MS).toISOString(),
      ended: true,
    });
    renderWithProviders(<SubscriptionPanel client={client(ended)} canManage />);
    expect(screen.getByText("Échu")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Changer d'offre" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Renouveler" }));
    await screen.findByRole("dialog");
    expect(screen.getByText(/une nouvelle période démarre aujourd'hui/)).toBeInTheDocument();
    expect(await offerInput()).toBeEnabled();
  });

  it("avant l'échéance : le renouvellement garde l'offre actuelle", async () => {
    renderWithProviders(<SubscriptionPanel client={client(subscription())} canManage />);
    fireEvent.click(screen.getByRole("button", { name: "Renouveler" }));
    const dialog = await screen.findByRole("dialog");
    // Offre actuelle affichée et verrouillée une fois la liste chargée.
    await waitFor(() =>
      expect(screen.getByLabelText(/^Offre/, { selector: "input" })).toHaveValue(
        "Premium (10 caméras · 365 jours)",
      ),
    );
    expect(screen.getByLabelText(/^Offre/, { selector: "input" })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Renouveler" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ planId: PREMIUM.id });
  });

  it("sans abonnement : propose « Attribuer une offre »", () => {
    renderWithProviders(<SubscriptionPanel client={client(null)} canManage />);
    expect(screen.getByText("Aucune offre n'est attribuée à ce client.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Attribuer une offre" })).toBeInTheDocument();
  });
});
