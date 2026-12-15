import type { OtpChallengeResponse, SessionUser, UserRole } from "@camera-ftp/shared";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../test/render";
import { authRoutes } from "./AuthRoutes";
import { RequireClient, RequireStaff } from "./guards";

const challenge: OtpChallengeResponse = {
  challengeId: "5b0f3c1e-8a52-4a5e-9a51-0c1e5a7f2d10",
  channel: "WHATSAPP",
  maskedPhone: "+237 6•• •• •• 88",
  expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
  resendAvailableAt: new Date(Date.now() + 60_000).toISOString(),
  attemptsRemaining: 5,
  fellBackToSms: false,
  devCode: "424242",
};

function user(role: UserRole, overrides: Partial<SessionUser> = {}): SessionUser {
  return {
    id: "8d7c2f4e-1b0a-4c39-9e64-3f1d2a5b6c70",
    login: role === "CLIENT" ? "client-demo" : "support",
    displayName: "Utilisateur Test",
    role,
    permissions: [],
    clientId: null,
    clientName: null,
    mustChangePassword: false,
    ...overrides,
  };
}

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** Simule l'API d'identité : pas de session au départ, puis l'utilisateur vérifié par OTP. */
function mockIdentityApi(verified: SessionUser | null) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((input: string, init?: RequestInit) => {
      const path = String(input);
      calls.push(`${init?.method ?? "GET"} ${path}`);
      if (path.endsWith("/auth/me") || path.endsWith("/auth/refresh")) {
        return Promise.resolve(json(401, { code: "AUTH_REQUIRED", message: "Session requise." }));
      }
      if (path.endsWith("/auth/login")) return Promise.resolve(json(201, challenge));
      if (path.endsWith("/auth/otp/verify") && verified) {
        return Promise.resolve(json(200, verified));
      }
      return Promise.resolve(json(404, { code: "NOT_FOUND", message: "Introuvable." }));
    }),
  );
  return calls;
}

function CurrentPath() {
  return <output data-testid="path">{useLocation().pathname}</output>;
}

function TestRoutes() {
  return (
    <>
      <Routes>
        {authRoutes()}
        <Route element={<RequireStaff />}>
          <Route path="/admin/clients" element={<h1>Console HOMNET</h1>} />
        </Route>
        <Route element={<RequireClient />}>
          <Route index element={<h1>Espace client</h1>} />
          <Route path="/cameras" element={<h1>Mes caméras</h1>} />
        </Route>
      </Routes>
      <CurrentPath />
    </>
  );
}

async function signIn(login: string) {
  fireEvent.change(await screen.findByLabelText(/^Identifiant/), { target: { value: login } });
  fireEvent.change(screen.getByLabelText(/^Mot de passe/), { target: { value: "Secret123!" } });
  fireEvent.click(screen.getByRole("button", { name: "Continuer" }));

  expect(await screen.findByText(/code OTP : 424242/)).toBeInTheDocument();
  const digits = screen.getAllByRole("textbox");
  expect(digits).toHaveLength(6);
  digits.forEach((input, index) => {
    fireEvent.change(input, { target: { value: "424242"[index] } });
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("authentification commune à tous les profils", () => {
  it("renvoie un visiteur vers l'écran de connexion unique", async () => {
    mockIdentityApi(null);
    renderWithProviders(<TestRoutes />, { route: "/cameras" });

    expect(await screen.findByRole("heading", { name: "Connexion" })).toBeInTheDocument();
    expect(screen.getByTestId("path")).toHaveTextContent("/connexion");
  });

  it.each([
    ["/login", "/connexion"],
    ["/admin/connexion", "/connexion"],
    ["/admin/mot-de-passe-oublie", "/mot-de-passe-oublie"],
  ])("redirige l'ancienne adresse %s vers %s", async (legacy, target) => {
    mockIdentityApi(null);
    renderWithProviders(<TestRoutes />, { route: legacy });

    await waitFor(() => expect(screen.getByTestId("path")).toHaveTextContent(target));
  });

  it("conduit un profil support vers la console après le code OTP", async () => {
    const calls = mockIdentityApi(user("SUPPORT"));
    renderWithProviders(<TestRoutes />, { route: "/connexion" });

    await signIn("support");

    expect(await screen.findByRole("heading", { name: "Console HOMNET" })).toBeInTheDocument();
    expect(screen.getByTestId("path")).toHaveTextContent("/admin/clients");
    expect(calls).toContain("POST /api/v1/auth/login");
    expect(calls).toContain("POST /api/v1/auth/otp/verify");
  });

  it("conduit un client vers son espace avec le même écran de connexion", async () => {
    mockIdentityApi(user("CLIENT", { clientName: "BTP Ndjock" }));
    renderWithProviders(<TestRoutes />, { route: "/connexion" });

    await signIn("client-demo");

    expect(await screen.findByRole("heading", { name: "Espace client" })).toBeInTheDocument();
    expect(screen.getByTestId("path")).toHaveTextContent(/^\/$/);
  });

  it("impose le changement d'un mot de passe temporaire, quel que soit le profil", async () => {
    mockIdentityApi(user("ADMIN", { mustChangePassword: true }));
    renderWithProviders(<TestRoutes />, { route: "/connexion" });

    await signIn("admin");

    await waitFor(() =>
      expect(screen.getByTestId("path")).toHaveTextContent("/changer-mot-de-passe"),
    );
  });
});
