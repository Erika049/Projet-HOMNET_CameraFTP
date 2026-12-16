import type TestAgent from "supertest/lib/agent";
import { CameraAlertsService } from "../src/modules/cameras/camera-alerts.service";
import {
  createTestApp,
  createUser,
  signIn,
  type TestContext,
  uid,
  uniquePhone,
} from "./support/app";

/**
 * Limites de l'offre à la réception (CAM-11, décision HOMNET PC-2) : les dépassements signalés
 * par le worker préviennent le client (cloche du portail, e-mail) et HOMNET (console).
 */
describe("Alertes de limite d'offre à la réception (e2e)", () => {
  let ctx: TestContext;
  let clientId: string;
  let cameraId: string;
  let clientUser: TestAgent;
  let admin: TestAgent;
  const GB = 1024 ** 3;
  const alerts = () => ctx.app.get(CameraAlertsService);

  beforeAll(async () => {
    ctx = await createTestApp();
    const login = `alertes-${uid()}`;
    const client = await ctx.prisma.client.create({
      data: {
        code: `CLI-${uid().toUpperCase()}`,
        login,
        name: "Alertes Offre E2E",
        email: `${login}@example.cm`,
        phone: uniquePhone(),
        status: "ACTIVE",
        storagePrefix: `clients/${login}/`,
      },
    });
    clientId = client.id;
    const camera = await ctx.prisma.camera.create({
      data: {
        clientId,
        name: "Portail Akwa",
        serialNumber: `SN-${uid()}`,
        manufacturer: "HIKVISION",
        status: "ACTIVE",
        captureIntervalSeconds: 2,
      },
    });
    cameraId = camera.id;
    const c = await createUser(ctx.prisma, "CLIENT", { clientId });
    clientUser = await signIn(ctx, c.login, c.password, c.phone);
    const a = await createUser(ctx.prisma, "ADMIN");
    admin = await signIn(ctx, a.login, a.password, a.phone);
  });

  afterAll(async () => ctx.close());

  const sent = (event: string) =>
    ctx.prisma.notification.findMany({ where: { clientId, event }, orderBy: { channel: "asc" } });

  it("fréquence dépassée : cloche du client et console HOMNET, une seule fois par heure", async () => {
    await alerts().handle({ kind: "RATE_LIMITED", cameraId, minCaptureIntervalSec: 3 });
    await alerts().handle({ kind: "RATE_LIMITED", cameraId, minCaptureIntervalSec: 3 });

    const rows = await sent("camera.rate_limited");
    expect(rows.map((r) => r.channel)).toEqual(["PORTAL", "CONSOLE"]);
    expect(rows[0]?.subject).toBe("Fréquence trop élevée : Portail Akwa");
    expect(rows[0]?.body).toContain("(1 image / 3 s)");

    const portal = await clientUser.get("/api/v1/notifications").expect(200);
    expect(portal.body.items.map((n: { event: string }) => n.event)).toContain(
      "camera.rate_limited",
    );
    const staff = await admin.get("/api/v1/notifications").query({ limit: 100 }).expect(200);
    expect(
      staff.body.items.some(
        (n: { event: string; subject: string }) =>
          n.event === "camera.rate_limited" && n.subject.includes("Portail Akwa"),
      ),
    ).toBe(true);
  });

  it("résolution dépassée : portail, e-mail au client et console", async () => {
    await alerts().handle({
      kind: "RESOLUTION_EXCEEDED",
      cameraId,
      width: 2560,
      height: 1440,
      maxWidth: 1920,
      maxHeight: 1080,
    });
    const rows = await sent("camera.resolution_exceeded");
    expect(rows.map((r) => r.channel).sort()).toEqual(["CONSOLE", "EMAIL", "PORTAL"]);
    expect(rows.find((r) => r.channel === "EMAIL")?.recipient).toMatch(/@example\.cm$/);
    expect(rows[0]?.body).toContain("2560 × 1440");
  });

  it("stockage : un message au seuil de 90 %, un autre au quota, sans répétition", async () => {
    await alerts().handle({
      kind: "STORAGE_THRESHOLD",
      clientId,
      usedBytes: 4.75 * GB,
      quotaBytes: 5 * GB,
    });
    await alerts().handle({
      kind: "STORAGE_THRESHOLD",
      clientId,
      usedBytes: 4.8 * GB,
      quotaBytes: 5 * GB,
    });
    await alerts().handle({
      kind: "STORAGE_THRESHOLD",
      clientId,
      usedBytes: 5 * GB,
      quotaBytes: 5 * GB,
    });

    const consoleRows = (await sent("storage.threshold")).filter((r) => r.channel === "CONSOLE");
    expect(consoleRows.map((r) => r.subject).sort()).toEqual([
      "Stockage utilisé à 100 %",
      "Stockage utilisé à 95 %",
    ]);
  });

  it("caméra inconnue : aucune notification, aucune erreur", async () => {
    await expect(
      alerts().handle({
        kind: "RATE_LIMITED",
        cameraId: "00000000-0000-4000-8000-000000000000",
        minCaptureIntervalSec: 1,
      }),
    ).resolves.toBeUndefined();
  });
});
