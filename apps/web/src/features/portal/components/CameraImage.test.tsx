import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../test/render";
import { CameraImage } from "./CameraImage";

let calls: { url: string; method: string }[];

function stubFetch(imageStatus: number) {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((input: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ url: String(input), method });
      const status = String(input).endsWith("/auth/refresh") ? 200 : imageStatus;
      return Promise.resolve(new Response(null, { status }));
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const refreshes = () => calls.filter((c) => c.url.endsWith("/auth/refresh"));

describe("CameraImage", () => {
  it("affiche l'image servie par l'API pour le client", () => {
    stubFetch(200);
    renderWithProviders(<CameraImage imageId="42" alt="Grue, 16/12 10:00" />);
    expect(screen.getByAltText("Grue, 16/12 10:00")).toHaveAttribute(
      "src",
      "/api/v1/portal/images/42/content",
    );
  });

  it("stockage indisponible : message d'erreur, sans toucher à la session", async () => {
    stubFetch(503);
    renderWithProviders(<CameraImage imageId="42" alt="Grue" />);
    fireEvent.error(screen.getByAltText("Grue"));

    expect(await screen.findByText("Image indisponible")).toBeInTheDocument();
    expect(calls).toEqual([{ url: "/api/v1/portal/images/42/content", method: "HEAD" }]);
    expect(refreshes()).toHaveLength(0);
  });

  it("session expirée (401) : rafraîchie une seule fois puis nouvel essai", async () => {
    stubFetch(401);
    renderWithProviders(<CameraImage imageId="42" alt="Grue" />);
    fireEvent.error(screen.getByAltText("Grue"));

    await waitFor(() =>
      expect(screen.getByAltText("Grue")).toHaveAttribute(
        "src",
        "/api/v1/portal/images/42/content?essai=1",
      ),
    );
    expect(refreshes()).toHaveLength(1);

    // Le second échec est définitif : pas de nouveau rafraîchissement.
    fireEvent.error(screen.getByAltText("Grue"));
    expect(await screen.findByText("Image indisponible")).toBeInTheDocument();
    expect(refreshes()).toHaveLength(1);
  });
});
