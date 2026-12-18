import type TestAgent from "supertest/lib/agent";
import {
  createTestApp,
  createUser,
  signIn,
  type TestContext,
  uid,
  uniquePhone,
} from "./support/app";

/** Recherche rapide de la console (ADM-03, cahier des charges §11.3). */
describe("Recherche globale de la console (e2e)", () => {
  let ctx: TestContext;
  let admin: TestAgent;
  let support: TestAgent;
  const token = `zq${uid()}`; // présent dans tous les libellés créés, unique à ce test
  let clientId: string;
  let cameraId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    const login = `recherche-${uid()}`;
    clientId = (
      await ctx.prisma.client.create({
        data: {
          code: `CLI-${uid().toUpperCase()}`,
          login,
          name: `Société ${token}`,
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
          name: "Grue principale",
          serialNumber: `SN-${uid()}`,
          manufacturer: "HIKVISION",
          status: "ACTIVE",
        },
      })
    ).id;
    const day = new Date("2026-03-14T00:00:00.000Z");
    const folder = await ctx.prisma.dayFolder.create({
      data: {
        clientId,
        cameraId,
        day,
        imageCount: 1,
        currentUntil: new Date(day.getTime() + 7 * 86_400_000),
        retentionEndsAt: new Date(day.getTime() + 97 * 86_400_000),
      },
    });
    await ctx.prisma.image.create({
      data: {
        clientId,
        cameraId,
        folderId: folder.id,
        objectKey: `clients/${login}/${uid()}.jpg`,
        originalFilename: `${token}-portail.jpg`,
        capturedAt: day,
        receivedAt: day,
        format: "JPEG",
        width: 1280,
        height: 720,
        sizeBytes: 1000,
        sha256: "d".repeat(64),
        status: "AVAILABLE",
      },
    });
    await ctx.prisma.evidenceProtection.create({
      data: {
        clientId,
        cameraId,
        periodStart: day,
        periodEnd: new Date(day.getTime() + 3_600_000),
        reason: "Vol",
        incidentReference: `PV-${token}`,
      },
    });
    const a = await createUser(ctx.prisma, "ADMIN");
    admin = await signIn(ctx, a.login, a.password, a.phone);
    const s = await createUser(ctx.prisma, "SUPPORT");
    support = await signIn(ctx, s.login, s.password, s.phone);
  });

  afterAll(async () => {
    await ctx.close();
  });

  it("trouve client, caméra, image et demande ; un dossier par sa date", async () => {
    const res = await admin.get(`/api/v1/admin/search?q=${token}`).expect(200);
    expect(res.body.clients).toEqual([expect.objectContaining({ id: clientId })]);
    expect(res.body.cameras).toEqual([
      expect.objectContaining({ id: cameraId, clientName: `Société ${token}` }),
    ]);
    expect(res.body.images).toEqual([
      expect.objectContaining({ originalFilename: `${token}-portail.jpg`, clientId, cameraId }),
    ]);
    expect(res.body.requests).toEqual([
      expect.objectContaining({ kind: "EVIDENCE", status: "REQUESTED", tab: "pending" }),
    ]);
    expect(res.body.folders).toEqual([expect.objectContaining({ day: "2026-03-14", cameraId })]);
    expect(res.body.videos).toEqual([]);

    const byDay = await admin.get("/api/v1/admin/search?q=14/03/2026").expect(200);
    expect(byDay.body.folders.some((f: { cameraId: string }) => f.cameraId === cameraId)).toBe(
      true,
    );
  });

  it("support : seules les catégories autorisées sont cherchées", async () => {
    const res = await support.get(`/api/v1/admin/search?q=${token}`).expect(200);
    expect(res.body.clients).toHaveLength(1);
    expect(res.body.cameras).toHaveLength(1);
    expect(res.body.folders).toBeNull();
    expect(res.body.images).toBeNull();
    expect(res.body.requests).toBeNull();
  });

  it("terme trop court refusé ; client du portail refusé", async () => {
    await admin.get("/api/v1/admin/search?q=a").expect(400);
    const c = await createUser(ctx.prisma, "CLIENT", { clientId });
    const portal = await signIn(ctx, c.login, c.password, c.phone);
    await portal.get(`/api/v1/admin/search?q=${token}`).expect(403);
  });
});
