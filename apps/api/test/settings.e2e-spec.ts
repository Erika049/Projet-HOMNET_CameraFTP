import type TestAgent from "supertest/lib/agent";
import { CameraTransferAccountsService } from "../src/modules/cameras/camera-transfer-accounts.service";
import { createTestApp, createUser, signIn, type TestContext } from "./support/app";

/** Paramètres de réception des images (CAM-10, docs/security.md §6, ADR-0007). */
describe("Paramètres de réception (e2e)", () => {
  let ctx: TestContext;
  let superAdmin: TestAgent;
  let admin: TestAgent;

  beforeAll(async () => {
    ctx = await createTestApp();
    // Lignes créées par le seed en développement et en production.
    await ctx.prisma.setting.createMany({
      data: [
        { key: "reception.max_file_size_mb", value: 5, description: "Taille maximale" },
        { key: "reception.allowed_formats", value: ["jpeg", "png"], description: "Formats" },
      ],
      skipDuplicates: true,
    });
    const s = await createUser(ctx.prisma, "SUPER_ADMIN");
    superAdmin = await signIn(ctx, s.login, s.password, s.phone);
    const a = await createUser(ctx.prisma, "ADMIN");
    admin = await signIn(ctx, a.login, a.password, a.phone);
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await ctx.close();
  });

  it("modifie la taille maximale, l'applique aux comptes caméra et l'audite", async () => {
    const apply = jest
      .spyOn(ctx.app.get(CameraTransferAccountsService), "applyUploadLimit")
      .mockResolvedValueOnce({ updated: 2, failed: 0 });

    const res = await superAdmin
      .patch("/api/v1/admin/settings/reception.max_file_size_mb")
      .send({ value: 8 })
      .expect(200);

    expect(res.body).toMatchObject({ key: "reception.max_file_size_mb", value: 8 });
    expect(res.body.warning).toBeUndefined();
    expect(apply).toHaveBeenCalledTimes(1);
    const row = await ctx.prisma.setting.findUniqueOrThrow({
      where: { key: "reception.max_file_size_mb" },
    });
    expect(row.value).toBe(8);
    const audit = await ctx.prisma.auditLog.findFirst({
      where: { action: "setting.updated", entityId: "reception.max_file_size_mb" },
      orderBy: { occurredAt: "desc" },
    });
    expect(audit?.details).toMatchObject({ from: 5, to: 8 });
  });

  it("signale sans annuler le réglage une application partielle sur SFTPGo", async () => {
    jest
      .spyOn(ctx.app.get(CameraTransferAccountsService), "applyUploadLimit")
      .mockResolvedValueOnce({ updated: 1, failed: 1 });

    const res = await superAdmin
      .patch("/api/v1/admin/settings/reception.max_file_size_mb")
      .send({ value: 6 })
      .expect(200);

    expect(res.body.value).toBe(6);
    expect(res.body.warning).toMatch(/non appliquée à 1 compte/);
  });

  it.each([
    ["0 Mo", 0],
    ["plus de 20 Mo", 25],
    ["décimal", 2.5],
    ["texte", "5"],
  ])("refuse (400) une taille %s sans rien modifier", async (_label, value) => {
    const before = await ctx.prisma.setting.findUniqueOrThrow({
      where: { key: "reception.max_file_size_mb" },
    });
    const res = await superAdmin
      .patch("/api/v1/admin/settings/reception.max_file_size_mb")
      .send({ value })
      .expect(400);
    expect(res.body.code).toBe("VALIDATION_ERROR");
    const after = await ctx.prisma.setting.findUniqueOrThrow({
      where: { key: "reception.max_file_size_mb" },
    });
    expect(after.value).toEqual(before.value);
  });

  it("active BMP et WebP ; refuse une liste sans JPEG ou PNG, un format inconnu ou en double", async () => {
    const ok = await superAdmin
      .patch("/api/v1/admin/settings/reception.allowed_formats")
      .send({ value: ["jpeg", "png", "webp", "bmp"] })
      .expect(200);
    expect(ok.body.value).toEqual(["jpeg", "png", "webp", "bmp"]);

    for (const value of [["jpeg"], ["jpeg", "png", "gif"], ["jpeg", "png", "png"], "jpeg"]) {
      const res = await superAdmin
        .patch("/api/v1/admin/settings/reception.allowed_formats")
        .send({ value })
        .expect(400);
      expect(res.body.code).toBe("VALIDATION_ERROR");
    }
    const row = await ctx.prisma.setting.findUniqueOrThrow({
      where: { key: "reception.allowed_formats" },
    });
    expect(row.value).toEqual(["jpeg", "png", "webp", "bmp"]);
  });

  it("réservé au super-administrateur : un administrateur reçoit 403", async () => {
    await admin.get("/api/v1/admin/settings").expect(403);
    await admin
      .patch("/api/v1/admin/settings/reception.max_file_size_mb")
      .send({ value: 3 })
      .expect(403);
  });
});
