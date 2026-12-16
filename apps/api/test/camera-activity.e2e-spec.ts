import { CameraActivityService } from "../src/modules/cameras/camera-activity.service";
import { createTestApp, type TestContext, uid, uniquePhone } from "./support/app";

/** États de la caméra et détection d'inactivité (CAM-06, cahier des charges §6.5). */
describe("Détection d'inactivité des caméras (e2e)", () => {
  let ctx: TestContext;
  let clientId: string;
  const minutesAgo = (now: Date, m: number) => new Date(now.getTime() - m * 60_000);

  beforeAll(async () => {
    ctx = await createTestApp();
    const login = `activite-${uid()}`;
    const client = await ctx.prisma.client.create({
      data: {
        code: `CLI-${uid().toUpperCase()}`,
        login,
        name: "Activité E2E",
        email: `${login}@example.cm`,
        phone: uniquePhone(),
        status: "ACTIVE",
        storagePrefix: `clients/${login}/`,
      },
    });
    clientId = client.id;
  });

  afterAll(async () => ctx.close());

  async function camera(name: string, status: string, intervalSeconds: number, last: Date | null) {
    return ctx.prisma.camera.create({
      data: {
        clientId,
        name,
        serialNumber: `SN-${uid()}`,
        manufacturer: "HIKVISION",
        status: status as "ACTIVE",
        captureIntervalSeconds: intervalSeconds,
        lastImageAt: last,
      },
    });
  }

  it("passe hors ligne, remet en ligne et notifie, selon la fréquence de chaque caméra", async () => {
    const now = new Date();
    // Marges larges : les réglages de la base de test peuvent être modifiés par d'autres
    // fichiers de test (3 à 5 captures manquées, 10 à 15 minutes minimum).
    const silent = await camera("Grue muette", "ACTIVE", 60, minutesAgo(now, 120));
    const slow = await camera("Caméra lente", "ACTIVE", 6_000, minutesAgo(now, 120));
    const back = await camera("Caméra revenue", "OFFLINE", 60, minutesAgo(now, 1));
    const pending = await camera("Caméra neuve", "PENDING", 60, null);
    const suspended = await camera("Caméra suspendue", "SUSPENDED", 60, minutesAgo(now, 90));

    const result = await ctx.app.get(CameraActivityService).sweep(now);
    expect(result.wentOffline).toBeGreaterThanOrEqual(1);
    expect(result.backOnline).toBeGreaterThanOrEqual(1);

    const status = async (id: string) =>
      (await ctx.prisma.camera.findUniqueOrThrow({ where: { id } })).status;
    expect(await status(silent.id)).toBe("OFFLINE"); // 2 h sans image à 1 image/min
    expect(await status(slow.id)).toBe("ACTIVE"); // 2 h < 3 captures de 100 min
    expect(await status(back.id)).toBe("ACTIVE");
    expect(await status(pending.id)).toBe("PENDING");
    expect(await status(suspended.id)).toBe("SUSPENDED");

    const sent = await ctx.prisma.notification.findMany({
      where: { clientId, channel: "CONSOLE" },
      select: { event: true, subject: true },
      orderBy: { createdAt: "asc" },
    });
    expect(sent).toEqual(
      expect.arrayContaining([
        { event: "camera.offline", subject: "Caméra hors ligne : Grue muette" },
        { event: "camera.back_online", subject: "Caméra de retour en ligne : Caméra revenue" },
      ]),
    );
    expect(sent.some((n) => n.subject.includes("Caméra lente"))).toBe(false);

    // Seconde vérification : aucun nouveau changement ni doublon d'alerte.
    await ctx.app.get(CameraActivityService).sweep(now);
    const again = await ctx.prisma.notification.count({ where: { clientId, channel: "CONSOLE" } });
    expect(again).toBe(sent.length);
  });
});
