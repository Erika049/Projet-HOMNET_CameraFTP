import { randomUUID } from "node:crypto";
import type TestAgent from "supertest/lib/agent";
import { createTestApp, createUser, signIn, type TestContext } from "./support/app";

/**
 * Enveloppe d'erreur des caméras (docs/conventions.md) : le code et le message métier doivent
 * arriver au client, et non le code générique du statut HTTP.
 */
describe("Caméras : codes d'erreur (e2e)", () => {
  let ctx: TestContext;
  let admin: TestAgent;

  beforeAll(async () => {
    ctx = await createTestApp();
    const a = await createUser(ctx.prisma, "ADMIN");
    admin = await signIn(ctx, a.login, a.password, a.phone);
  });

  afterAll(async () => ctx.close());

  it("statut de filtre inconnu : 422 INVALID_CAMERA_STATUS", async () => {
    const res = await admin.get("/api/v1/admin/cameras").query({ status: "BROKEN" }).expect(422);
    expect(res.body).toMatchObject({
      code: "INVALID_CAMERA_STATUS",
      message: "Le statut caméra demandé est invalide.",
    });
  });

  it("identifiant mal formé : 400 INVALID_CAMERA_ID", async () => {
    const res = await admin.get("/api/v1/admin/cameras/pas-un-uuid").expect(400);
    expect(res.body).toMatchObject({
      code: "INVALID_CAMERA_ID",
      message: "L’identifiant de la caméra est invalide.",
    });
  });

  it("caméra inconnue : 404 CAMERA_NOT_FOUND", async () => {
    const res = await admin.get(`/api/v1/admin/cameras/${randomUUID()}`).expect(404);
    expect(res.body).toMatchObject({
      code: "CAMERA_NOT_FOUND",
      message: "La caméra demandée est introuvable.",
    });
  });

  it("formulaire invalide : 422 INVALID_CAMERA_REQUEST avec le détail des champs", async () => {
    const res = await admin.post("/api/v1/admin/cameras").send({ name: "" }).expect(422);
    expect(res.body.code).toBe("INVALID_CAMERA_REQUEST");
    expect(res.body.message).toBe("Les paramètres de la caméra sont invalides.");
    expect(Array.isArray(res.body.details)).toBe(true);
    expect(res.body.details.length).toBeGreaterThan(0);
  });

  it("client propriétaire inconnu : 404 CAMERA_CLIENT_NOT_FOUND", async () => {
    const res = await admin
      .post("/api/v1/admin/cameras")
      .send({
        clientId: randomUUID(),
        name: "Portail",
        serialNumber: `SN-${randomUUID().slice(0, 8)}`,
        manufacturer: "HIKVISION",
        location: "Entrée principale",
        resolutionWidth: 1920,
        resolutionHeight: 1080,
      })
      .expect(404);
    expect(res.body).toMatchObject({
      code: "CAMERA_CLIENT_NOT_FOUND",
      message: "Le client propriétaire est introuvable.",
    });
  });

  it("vidéos du portail ouvertes par un compte HOMNET : 401 AUTH_REQUIRED", async () => {
    const res = await admin.get("/api/v1/portal/videos").expect(401);
    expect(res.body).toMatchObject({
      code: "AUTH_REQUIRED",
      message: "Vous devez être connecté pour accéder à cet espace.",
    });
  });
});
