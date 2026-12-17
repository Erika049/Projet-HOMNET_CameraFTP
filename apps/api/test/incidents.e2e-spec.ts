import type { IncidentItem } from "@camera-ftp/shared";
import type TestAgent from "supertest/lib/agent";
import {
  createTestApp,
  createUser,
  signIn,
  type TestContext,
  uid,
  uniquePhone,
} from "./support/app";

const DAY_MS = 86_400_000;

/** Journal des incidents de la supervision (ADM-04, cahier des charges §11.5). */
describe("Journal des incidents (e2e)", () => {
  let ctx: TestContext;
  let support: TestAgent;
  const clientName = `Incidents ${uid()}`;
  let clientId: string;
  let cameraId: string;

  const mine = (items: IncidentItem[]): IncidentItem[] =>
    items.filter((i) => i.clientName === clientName);

  beforeAll(async () => {
    ctx = await createTestApp();
    const login = `incidents-${uid()}`;
    clientId = (
      await ctx.prisma.client.create({
        data: {
          code: `CLI-${uid().toUpperCase()}`,
          login,
          name: clientName,
          email: `${login}@example.cm`,
          phone: uniquePhone(),
          status: "ACTIVE",
          storagePrefix: `clients/${login}/`,
        },
      })
    ).id;
    cameraId = (
      await ctx.prisma.camera.create({
        data: {
          clientId,
          name: "Quai 3",
          serialNumber: `SN-${uid()}`,
          manufacturer: "HIKVISION",
          status: "ACTIVE",
        },
      })
    ).id;
    const now = Date.now();
    await ctx.prisma.receptionLog.create({
      data: {
        cameraId,
        transferUsername: "cam-quai3",
        filename: "quai3-0001.png",
        outcome: "REJECTED_FORMAT",
        reason: "PNG non accepté",
        quarantineKey: "quarantine/quai3-0001.png",
      },
    });
    await ctx.prisma.timelapseVideo.create({
      data: {
        clientId,
        cameraId,
        name: "Semaine 50",
        periodStart: new Date(now - DAY_MS),
        periodEnd: new Date(now),
        status: "FAILED",
        errorCode: "FFMPEG_EXIT",
        errorMessage: "code 1",
      },
    });
    await ctx.prisma.exportRequest.create({
      data: {
        clientId,
        cameraId,
        periodStart: new Date(now - DAY_MS),
        periodEnd: new Date(now),
        status: "FAILED",
      },
    });
    await ctx.prisma.notification.create({
      data: {
        clientId,
        event: "camera.offline",
        channel: "EMAIL",
        subject: "Caméra hors ligne",
        body: "…",
        status: "FAILED",
        error: "SMTP 550",
      },
    });
    // Dossier dont la conservation a pris fin hier, non supprimé et non protégé : anomalie.
    const day = new Date(Date.UTC(2026, 8, 1));
    await ctx.prisma.dayFolder.create({
      data: {
        clientId,
        cameraId,
        day,
        imageCount: 12,
        currentUntil: new Date(now - 90 * DAY_MS),
        retentionEndsAt: new Date(now - DAY_MS),
      },
    });
    // Même situation mais couverte par une protection des preuves : pas une anomalie.
    const protectedDay = new Date(Date.UTC(2026, 8, 2));
    await ctx.prisma.dayFolder.create({
      data: {
        clientId,
        cameraId,
        day: protectedDay,
        currentUntil: new Date(now - 90 * DAY_MS),
        retentionEndsAt: new Date(now - DAY_MS),
      },
    });
    await ctx.prisma.evidenceProtection.create({
      data: {
        clientId,
        cameraId,
        periodStart: new Date(protectedDay.getTime() + 3_600_000),
        periodEnd: new Date(protectedDay.getTime() + 7_200_000),
        reason: "Litige",
        status: "ACTIVE",
      },
    });
    const s = await createUser(ctx.prisma, "SUPPORT");
    support = await signIn(ctx, s.login, s.password, s.phone);
  });

  afterAll(async () => {
    await ctx.close();
  });

  const get = (query: string) =>
    support.get(`/api/v1/admin/supervision/incidents?period=7d&limit=50&${query}`).expect(200);

  it("une ligne par catégorie, avec le diagnostic", async () => {
    const reception = mine((await get("category=RECEPTION")).body.items);
    expect(reception).toEqual([
      expect.objectContaining({
        category: "RECEPTION",
        title: "quai3-0001.png",
        cameraName: "Quai 3",
        detail: expect.stringContaining("quarantaine : quarantine/quai3-0001.png"),
      }),
    ]);
    expect(reception[0]?.detail).toContain("Format refusé");

    const video = mine((await get("category=VIDEO")).body.items);
    expect(video).toEqual([expect.objectContaining({ detail: "FFMPEG_EXIT · code 1" })]);

    expect(mine((await get("category=EXPORT")).body.items)).toHaveLength(1);

    const notif = mine((await get("category=NOTIFICATION")).body.items);
    expect(notif[0]?.detail).toContain("SMTP 550");

    const archive = mine((await get("category=ARCHIVE")).body.items);
    expect(archive).toEqual([
      expect.objectContaining({
        title: "Dossier du 2026-09-01",
        detail: expect.stringContaining("Fin de conservation dépassée"),
      }),
    ]);
  });

  it("vue d'ensemble : comptes par catégorie et pagination", async () => {
    const all = await get("");
    for (const c of ["RECEPTION", "VIDEO", "EXPORT", "ARCHIVE", "NOTIFICATION"]) {
      expect(all.body.counts[c]).toBeGreaterThanOrEqual(1);
    }
    expect(all.body.total).toBe(
      Object.values(all.body.counts as Record<string, number>).reduce((a, b) => a + b, 0),
    );
    const page = await support
      .get("/api/v1/admin/supervision/incidents?period=7d&limit=2&page=1")
      .expect(200);
    expect(page.body.items).toHaveLength(2);
    await support.get("/api/v1/admin/supervision/incidents?category=AUTRE").expect(400);
  });

  it("réservé aux profils HOMNET", async () => {
    const c = await createUser(ctx.prisma, "CLIENT", { clientId });
    const portal = await signIn(ctx, c.login, c.password, c.phone);
    await portal.get("/api/v1/admin/supervision/incidents").expect(403);
  });
});
