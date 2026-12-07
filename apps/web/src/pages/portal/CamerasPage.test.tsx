import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "../../test/render";
import { CamerasPage } from "./CamerasPage";

describe("CamerasPage", () => {
  it("affiche les caméras du client", async () => {
    renderWithProviders(<CamerasPage />);

    expect(await screen.findByText("Chantier Bonapriso – Entrée")).toBeInTheDocument();
    expect(screen.getByText("Entrepôt Bassa")).toBeInTheDocument();
    expect(screen.getByText("Showroom Akwa")).toBeInTheDocument();
  });

  it("filtre les caméras hors ligne", async () => {
    renderWithProviders(<CamerasPage />);

    await screen.findByText("Chantier Bonapriso – Entrée");
    fireEvent.click(screen.getByText("Hors ligne (1)"));

    expect(screen.queryByText("Chantier Bonapriso – Entrée")).not.toBeInTheDocument();
    expect(screen.getByText("Entrepôt Bassa")).toBeInTheDocument();
    expect(screen.queryByText("Showroom Akwa")).not.toBeInTheDocument();
  });
});
