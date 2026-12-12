import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppRoutes } from "../../routes/AppRoutes";
import { renderWithProviders } from "../../test/render";

describe("authentification client", () => {
  it("redirige un visiteur non connecté vers la connexion", () => {
    renderWithProviders(<AppRoutes />, { route: "/cameras" });

    expect(screen.getByText("Connexion")).toBeInTheDocument();
  });

  it("connecte le client après le mot de passe et le code de vérification", async () => {
    renderWithProviders(<AppRoutes />, { route: "/login" });

    fireEvent.change(screen.getByLabelText("Mot de passe"), {
      target: { value: "Chantier1!" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Continuer" }));

    expect(await screen.findByText("Vérification")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Code de vérification/), {
      target: { value: "123456" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Valider" }));

    expect(await screen.findByText("Bonjour Awa")).toBeInTheDocument();
  });
});
