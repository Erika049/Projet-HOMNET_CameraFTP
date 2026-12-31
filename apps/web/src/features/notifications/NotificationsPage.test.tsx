import type { PortalNotification } from "@camera-ftp/shared";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/render";
import { NotificationsBell, unreadBadge } from "./NotificationsBell";
import { NotificationsPage } from "./NotificationsPage";

function notification(over: Partial<PortalNotification> = {}): PortalNotification {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    event: "video.ready",
    subject: "Votre timelapse est prêt",
    body: "La vidéo « Quai 2 » est disponible.",
    createdAt: "2026-12-16T09:00:00.000Z",
    readAt: null,
    ...over,
  };
}

let items: PortalNotification[];
let calls: { method: string; url: URL }[];

beforeEach(() => {
  calls = [];
  items = [
    notification(),
    notification({
      id: "22222222-2222-4222-8222-222222222222",
      subject: "Caméra hors ligne",
      readAt: "2026-12-16T10:00:00.000Z",
    }),
  ];
  vi.stubGlobal(
    "fetch",
    vi.fn((input: string, init?: RequestInit) => {
      const url = new URL(String(input), "http://x");
      const method = init?.method ?? "GET";
      calls.push({ method, url });
      const unread = items.filter((n) => !n.readAt).length;
      let body: unknown = null;
      let status = 204;
      if (method === "DELETE" && url.pathname.endsWith("/notifications")) {
        body = { deleted: items.length };
        status = 200;
        items = [];
      } else if (method === "DELETE") {
        items = items.filter((n) => !url.pathname.endsWith(`/${n.id}`));
      } else if (url.pathname.endsWith("/notifications/read-all")) {
        items = items.map((n) => ({ ...n, readAt: n.readAt ?? "2026-12-16T11:00:00.000Z" }));
        body = { updated: unread };
        status = 200;
      } else if (url.pathname.endsWith("/read")) {
        items = items.map((n) =>
          url.pathname.includes(n.id) ? { ...n, readAt: "2026-12-16T11:00:00.000Z" } : n,
        );
      } else {
        const list =
          url.searchParams.get("unread") === "true" ? items.filter((n) => !n.readAt) : items;
        body = { items: list, total: list.length, unread, page: 1, limit: 20 };
        status = 200;
      }
      return Promise.resolve(
        new Response(body === null ? null : JSON.stringify(body), {
          status,
          headers: { "content-type": "application/json" },
        }),
      );
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("unreadBadge", () => {
  it("affiche le nombre exact puis plafonne à 99+", () => {
    expect(unreadBadge(1)).toBe("1");
    expect(unreadBadge(99)).toBe("99");
    expect(unreadBadge(100)).toBe("99+");
  });
});

describe("NotificationsBell", () => {
  it("affiche le nombre de non lues et mène à la page Notifications", async () => {
    items.push(notification({ id: "33333333-3333-4333-8333-333333333333" }));
    renderWithProviders(<NotificationsBell to="/notifications" />);
    const bell = await screen.findByRole("link", { name: "Notifications : 2 non lues" });
    expect(bell.getAttribute("href")).toBe("/notifications");
    expect(screen.getByText("2")).toBeTruthy();
  });

  it("n'affiche aucun nombre sans notification non lue", async () => {
    items = items.map((n) => ({ ...n, readAt: "2026-12-16T10:00:00.000Z" }));
    renderWithProviders(<NotificationsBell to="/admin/notifications" />);
    const bell = await screen.findByRole("link", { name: "Notifications : aucune non lue" });
    expect(bell.getAttribute("href")).toBe("/admin/notifications");
    expect(screen.queryByText("0")).toBeNull();
  });
});

describe("NotificationsPage", () => {
  it("liste les notifications et signale les non lues", async () => {
    renderWithProviders(<NotificationsPage />);
    expect(await screen.findByText("Votre timelapse est prêt")).toBeTruthy();
    expect(screen.getByText("Caméra hors ligne")).toBeTruthy();
    expect(screen.getByText("1 notification non lue")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /^Marquer comme lue/ })).toHaveLength(1);
  });

  it("marque une notification comme lue", async () => {
    renderWithProviders(<NotificationsPage />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Marquer comme lue : Votre timelapse est prêt" }),
    );
    await screen.findByText("Toutes vos notifications sont lues.");
    expect(
      calls.some((c) => c.method === "POST" && c.url.pathname.endsWith(`/${items[0]!.id}/read`)),
    ).toBe(true);
    expect(screen.queryByRole("button", { name: /^Marquer comme lue/ })).toBeNull();
  });

  it("marque tout comme lu puis désactive le bouton", async () => {
    renderWithProviders(<NotificationsPage />);
    const button = await screen.findByRole("button", { name: "Tout marquer comme lu" });
    await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false));
    fireEvent.click(button);
    await screen.findByText("Toutes vos notifications sont lues.");
    expect(
      calls.some((c) => c.method === "POST" && c.url.pathname.endsWith("/notifications/read-all")),
    ).toBe(true);
    await waitFor(() => expect(button.hasAttribute("disabled")).toBe(true));
  });

  it("filtre les non lues et affiche l'état vide", async () => {
    renderWithProviders(<NotificationsPage />);
    await screen.findByText("Caméra hors ligne");
    fireEvent.click(screen.getByText("Non lues"));
    await waitFor(() => expect(screen.queryByText("Caméra hors ligne")).toBeNull());
    expect(calls.some((c) => c.url.searchParams.get("unread") === "true")).toBe(true);
    fireEvent.click(
      await screen.findByRole("button", { name: "Marquer comme lue : Votre timelapse est prêt" }),
    );
    expect(await screen.findByText("Aucune notification non lue")).toBeTruthy();
  });

  it("supprime une notification", async () => {
    renderWithProviders(<NotificationsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Supprimer : Caméra hors ligne" }));
    await waitFor(() => expect(screen.queryByText("Caméra hors ligne")).toBeNull());
    expect(screen.getByText("Votre timelapse est prêt")).toBeTruthy();
    expect(
      calls.some(
        (c) =>
          c.method === "DELETE" &&
          c.url.pathname.endsWith("/notifications/22222222-2222-4222-8222-222222222222"),
      ),
    ).toBe(true);
  });

  it("tout supprimer demande confirmation, puis vide la page", async () => {
    renderWithProviders(<NotificationsPage />);
    await screen.findByText("Caméra hors ligne");
    fireEvent.click(screen.getByRole("button", { name: "Tout supprimer" }));
    expect(await screen.findByText("Supprimer toutes les notifications ?")).toBeTruthy();
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);

    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Tout supprimer" }));
    expect(await screen.findByText("Aucune notification")).toBeTruthy();
    expect(
      calls.some((c) => c.method === "DELETE" && c.url.pathname.endsWith("/notifications")),
    ).toBe(true);
  });
});
