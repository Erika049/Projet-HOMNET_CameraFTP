import type { PrismaService } from "../../database/prisma.service";
import type { NotificationsService } from "../notifications/notifications.service";
import { EVENT_TEMPLATES } from "../notifications/templates";
import { CameraAlertsService } from "./camera-alerts.service";

const CAMERA_ID = "da5a88a1-397d-4a10-bb8e-7b5cecf9ef1a";
const CLIENT_ID = "b4f2c1d8-2f1a-4f6c-9d3e-7a1b2c3d4e5f";
const GB = 1024 ** 3;

function setup(camera: { clientId: string | null } | null = { clientId: CLIENT_ID }) {
  const prisma = {
    camera: {
      findUnique: jest
        .fn()
        .mockResolvedValue(camera && { id: CAMERA_ID, name: "Chantier Bonapriso", ...camera }),
    },
    client: { findUnique: jest.fn().mockResolvedValue({ id: CLIENT_ID, name: "Erika SARL" }) },
  };
  const notifications = { notify: jest.fn().mockResolvedValue([]) };
  const service = new CameraAlertsService(
    prisma as unknown as PrismaService,
    notifications as unknown as NotificationsService,
  );
  return { service, notifications, prisma };
}

describe("CameraAlertsService (CAM-11)", () => {
  it("fréquence dépassée : prévient le client et HOMNET, une fois par heure et par caméra", async () => {
    const { service, notifications } = setup();
    await service.handle({ kind: "RATE_LIMITED", cameraId: CAMERA_ID, minCaptureIntervalSec: 3 });
    expect(notifications.notify).toHaveBeenCalledWith({
      event: "camera.rate_limited",
      clientId: CLIENT_ID,
      payload: { cameraName: "Chantier Bonapriso", limit: "1 image / 3 s" },
      dedupeKey: `camera:${CAMERA_ID}`,
      dedupeWindowSeconds: 3600,
    });
  });

  it("résolution dépassée : message avec la résolution reçue et celle de l'offre", async () => {
    const { service, notifications } = setup();
    await service.handle({
      kind: "RESOLUTION_EXCEEDED",
      cameraId: CAMERA_ID,
      width: 2560,
      height: 1440,
      maxWidth: 1920,
      maxHeight: 1080,
    });
    const input = notifications.notify.mock.calls[0][0];
    expect(input).toMatchObject({
      event: "camera.resolution_exceeded",
      clientId: CLIENT_ID,
      payload: { resolution: "2560 × 1440", limit: "1920 × 1080" },
      dedupeWindowSeconds: 3600,
    });
    const template = EVENT_TEMPLATES["camera.resolution_exceeded"];
    expect(template.console).toBe(true);
    expect(template.render(input.payload).text).toContain(
      "au-delà de la résolution de votre offre (1920 × 1080)",
    );
  });

  it("caméra sans client (désassociée entre-temps) : aucune notification", async () => {
    const { service, notifications } = setup({ clientId: null });
    await service.handle({ kind: "RATE_LIMITED", cameraId: CAMERA_ID, minCaptureIntervalSec: 1 });
    expect(notifications.notify).not.toHaveBeenCalled();
  });

  it("stockage à 90 % : palier 90, pourcentage et volumes lisibles", async () => {
    const { service, notifications } = setup();
    await service.handle({
      kind: "STORAGE_THRESHOLD",
      clientId: CLIENT_ID,
      usedBytes: 4.75 * GB,
      quotaBytes: 5 * GB,
    });
    expect(notifications.notify).toHaveBeenCalledWith({
      event: "storage.threshold",
      clientId: CLIENT_ID,
      payload: { companyName: "Erika SARL", used: "4,8 Go", quota: "5 Go", percent: 95 },
      dedupeKey: `${CLIENT_ID}:90`,
      dedupeWindowSeconds: 86400,
    });
  });

  it("quota atteint : palier 100, pourcentage plafonné à 100 %", async () => {
    const { service, notifications } = setup();
    await service.handle({
      kind: "STORAGE_THRESHOLD",
      clientId: CLIENT_ID,
      usedBytes: 5 * GB + 300_000,
      quotaBytes: 5 * GB,
    });
    expect(notifications.notify.mock.calls[0][0]).toMatchObject({
      payload: { percent: 100 },
      dedupeKey: `${CLIENT_ID}:100`,
    });
  });

  it("réception bloquée (CAM-12) : HOMNET seul est prévenu, une fois par heure", async () => {
    const { service, notifications, prisma } = setup();
    await service.handle({
      kind: "INCOMING_BACKLOG",
      count: 3,
      oldestAt: "2026-12-17T08:15:00.000Z",
    });
    expect(notifications.notify).toHaveBeenCalledWith({
      event: "reception.backlog",
      payload: { count: 3, since: "17/12/2026 09:15" },
      dedupeKey: "incoming",
      dedupeWindowSeconds: 3600,
    });
    expect(prisma.camera.findUnique).not.toHaveBeenCalled();
    const template = EVENT_TEMPLATES["reception.backlog"];
    expect(template.clientChannels).toEqual([]);
    expect(template.console).toBe(true);
    expect(template.render({ count: 3, since: "17/12/2026 09:15" }).text).toContain(
      "3 fichier(s)",
    );
  });
});
