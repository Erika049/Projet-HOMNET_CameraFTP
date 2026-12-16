import type { PlatformSettingsService } from "../../common/settings/platform-settings.service";
import type { PrismaService } from "../../database/prisma.service";
import type { NotificationsService } from "../notifications/notifications.service";
import { CameraActivityService } from "./camera-activity.service";

const NOW = new Date("2026-12-16T10:00:00.000Z");
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000);

type Row = {
  id: string;
  name: string;
  clientId: string | null;
  captureIntervalSeconds: number;
  lastImageAt: Date | null;
};

function camera(id: string, intervalSeconds: number, lastMinutesAgo: number | null): Row {
  return {
    id,
    name: `Caméra ${id}`,
    clientId: "client-1",
    captureIntervalSeconds: intervalSeconds,
    lastImageAt: lastMinutesAgo === null ? null : minutesAgo(lastMinutesAgo),
  };
}

function setup(opts: {
  active?: Row[];
  offline?: Row[];
  settings?: Record<string, unknown>;
  updateCount?: number;
}) {
  const values: Record<string, unknown> = {
    "cameras.offline_missed_captures": 3,
    "cameras.offline_min_minutes": 10,
    "notifications.camera_offline_alert_enabled": true,
    ...opts.settings,
  };
  const settings = {
    get: jest.fn((key: string, fallback: unknown) => Promise.resolve(values[key] ?? fallback)),
    getBoolean: jest.fn((key: string, fallback: boolean) =>
      Promise.resolve((values[key] as boolean | undefined) ?? fallback),
    ),
  };
  const prisma = {
    camera: {
      findMany: jest.fn(({ where }: { where: { status: string } }) =>
        Promise.resolve(where.status === "ACTIVE" ? (opts.active ?? []) : (opts.offline ?? [])),
      ),
      updateMany: jest.fn().mockResolvedValue({ count: opts.updateCount ?? 1 }),
    },
    cameraStatusHistory: { create: jest.fn().mockResolvedValue({}) },
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation((fn: (tx: typeof prisma) => Promise<unknown>) =>
    fn(prisma),
  );
  const notifications = { notify: jest.fn().mockResolvedValue([]) };
  const service = new CameraActivityService(
    prisma as unknown as PrismaService,
    settings as unknown as PlatformSettingsService,
    notifications as unknown as NotificationsService,
  );
  return { service, prisma, notifications };
}

describe("CameraActivityService.sweep", () => {
  it("ne cherche que les caméras actives en retard sur le délai minimal", async () => {
    const { service, prisma } = setup({});
    await service.sweep(NOW);
    expect(prisma.camera.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { status: "ACTIVE", lastImageAt: { lt: minutesAgo(10) } } }),
    );
    // Les caméras en attente, suspendues ou désassociées ne sont jamais lues.
    const statuses = prisma.camera.findMany.mock.calls.map(([arg]) => arg.where.status);
    expect(statuses.sort()).toEqual(["ACTIVE", "OFFLINE"]);
  });

  it("délai propre à chaque caméra : N captures manquées, jamais moins que le minimum", async () => {
    const { service, prisma, notifications } = setup({
      active: [
        // 1 image/min : 3 × 1 min < 10 min → délai 10 min ; 12 min sans image → hors ligne.
        camera("rapide", 60, 12),
        // 1 image/10 min : 3 × 10 = 30 min ; 20 min sans image → toujours active.
        camera("lente", 600, 20),
        // 1 image/10 min, 31 min sans image → hors ligne.
        camera("lente-muette", 600, 31),
      ],
    });

    await expect(service.sweep(NOW)).resolves.toEqual({ wentOffline: 2, backOnline: 0 });

    const updated = prisma.camera.updateMany.mock.calls.map(([arg]) => arg.where.id);
    expect(updated).toEqual(["rapide", "lente-muette"]);
    expect(prisma.camera.updateMany).toHaveBeenCalledWith({
      where: { id: "rapide", status: "ACTIVE", lastImageAt: minutesAgo(12) },
      data: { status: "OFFLINE" },
    });
    expect(notifications.notify).toHaveBeenCalledWith({
      event: "camera.offline",
      clientId: "client-1",
      payload: { cameraName: "Caméra rapide", since: "16/12/2026 10:48" },
      dedupeKey: "camera:rapide",
      dedupeWindowSeconds: 1800,
    });
    // Début de l'interruption inscrit dans l'historique, daté de la dernière image (CAM-08).
    expect(prisma.cameraStatusHistory.create).toHaveBeenCalledTimes(2);
    expect(prisma.cameraStatusHistory.create).toHaveBeenCalledWith({
      data: {
        cameraId: "rapide",
        fromStatus: "ACTIVE",
        toStatus: "OFFLINE",
        reason: "Aucune image reçue dans le délai attendu",
        changedAt: minutesAgo(12),
      },
    });
  });

  it("remet en ligne une caméra hors ligne qui transmet de nouveau, et prévient le client", async () => {
    const { service, prisma, notifications } = setup({
      offline: [camera("revenue", 60, 1), camera("toujours-muette", 60, 45)],
    });

    await expect(service.sweep(NOW)).resolves.toEqual({ wentOffline: 0, backOnline: 1 });
    expect(prisma.camera.updateMany).toHaveBeenCalledTimes(1);
    expect(prisma.camera.updateMany).toHaveBeenCalledWith({
      where: { id: "revenue", status: "OFFLINE" },
      data: { status: "ACTIVE" },
    });
    expect(notifications.notify).toHaveBeenCalledWith(
      expect.objectContaining({ event: "camera.back_online", dedupeKey: "camera:revenue" }),
    );
    // Fin de l'interruption : datée de l'image qui a relancé la caméra.
    expect(prisma.cameraStatusHistory.create).toHaveBeenCalledWith({
      data: {
        cameraId: "revenue",
        fromStatus: "OFFLINE",
        toStatus: "ACTIVE",
        reason: "Images de nouveau reçues",
        changedAt: minutesAgo(1),
      },
    });
  });

  it("n'envoie aucune alerte si elle est désactivée, mais tient l'état à jour", async () => {
    const { service, prisma, notifications } = setup({
      active: [camera("a", 60, 30)],
      settings: { "notifications.camera_offline_alert_enabled": false },
    });
    await expect(service.sweep(NOW)).resolves.toEqual({ wentOffline: 1, backOnline: 0 });
    expect(prisma.camera.updateMany).toHaveBeenCalled();
    expect(notifications.notify).not.toHaveBeenCalled();
  });

  it("ne notifie pas si la caméra a changé entre-temps (image reçue, suspension)", async () => {
    const { service, prisma, notifications } = setup({
      active: [camera("a", 60, 30)],
      updateCount: 0,
    });
    await expect(service.sweep(NOW)).resolves.toEqual({ wentOffline: 0, backOnline: 0 });
    expect(notifications.notify).not.toHaveBeenCalled();
    // Aucun changement d'état : rien n'est inscrit dans l'historique.
    expect(prisma.cameraStatusHistory.create).not.toHaveBeenCalled();
  });

  it("réglages invalides en base : valeurs par défaut (3 captures, 10 minutes)", async () => {
    const { service, prisma } = setup({
      active: [camera("a", 60, 9), camera("b", 60, 11)],
      settings: { "cameras.offline_missed_captures": "beaucoup", "cameras.offline_min_minutes": 0 },
    });
    await expect(service.sweep(NOW)).resolves.toEqual({ wentOffline: 1, backOnline: 0 });
    expect(prisma.camera.updateMany.mock.calls[0]?.[0].where.id).toBe("b");
  });

  it("un échec d'envoi n'empêche pas le changement d'état", async () => {
    const { service, notifications } = setup({ active: [camera("a", 60, 30)] });
    notifications.notify.mockRejectedValueOnce(new Error("Redis indisponible"));
    await expect(service.sweep(NOW)).resolves.toEqual({ wentOffline: 1, backOnline: 0 });
  });
});
