import type TestAgent from "supertest/lib/agent";
import { SftpgoGateway } from "../src/modules/cameras/sftpgo.gateway";
import {
  createTestApp,
  createUser,
  signIn,
  type TestContext,
  uid,
  uniquePhone,
} from "./support/app";

const DAY_MS = 86_400_000;

/**
 * Transfert de propriété d'une caméra (CAM-07, cahier des charges §6.4, décision PC-9) :
 * opération dédiée, confirmée et historisée ; le nouveau propriétaire ne voit jamais les
 * anciennes images, l'ancien les garde jusqu'à leur suppression à J+30.
 */
describe("Transfert de propriété d'une caméra (e2e)", () => {
  let ctx: TestContext;
  let admin: TestAgent;
  let support: TestAgent;
  let oldOwner: TestAgent;
  let newOwner: TestAgent;
  let oldClientId: string;
  let newClientId: string;
  let gateway: {
    resetPassword: jest.SpyInstance;
    setUserEnabled: jest.SpyInstance;
    closeConnections: jest.SpyInstance;
  };

  async function client(name: string, status: "ACTIVE" | "DEACTIVATED" = "ACTIVE") {
    const login = `transfert-${uid()}`;
    return ctx.prisma.client.create({
      data: {
        code: `CLI-${uid().toUpperCase()}`,
        login,
        name,
        email: `${login}@example.cm`,
        phone: uniquePhone(),
        status,
        storagePrefix: `clients/${login}/`,
      },
    });
  }

  async function portalUser(clientId: string) {
    const user = await createUser(ctx.prisma, "CLIENT", { clientId });
    return signIn(ctx, user.login, user.password, user.phone);
  }

  /** Caméra active avec son compte de transfert et une image reçue chez son propriétaire. */
  async function cameraWithImage(name: string, status: "ACTIVE" | "SUSPENDED" = "ACTIVE") {
    const now = new Date();
    const camera = await ctx.prisma.camera.create({
      data: {
        clientId: oldClientId,
        name,
        serialNumber: `SN-${uid()}`,
        manufacturer: "HIKVISION",
        status,
        captureIntervalSeconds: 60,
        lastImageAt: now,
        transferAccount: {
          create: { username: `cam${uid()}`, homeDir: `/cameras/${uid()}`, status: "ACTIVE" },
        },
      },
    });
    const folder = await ctx.prisma.dayFolder.create({
      data: {
        clientId: oldClientId,
        cameraId: camera.id,
        day: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())),
        imageCount: 1,
        currentUntil: new Date(now.getTime() + 7 * DAY_MS),
        retentionEndsAt: new Date(now.getTime() + 37 * DAY_MS),
      },
    });
    const image = await ctx.prisma.image.create({
      data: {
        clientId: oldClientId,
        cameraId: camera.id,
        folderId: folder.id,
        objectKey: `clients/ancien/${uid()}.jpg`,
        originalFilename: "avant-transfert.jpg",
        capturedAt: now,
        receivedAt: now,
        format: "JPEG",
        width: 1280,
        height: 720,
        sizeBytes: 1000,
        sha256: "c".repeat(64),
        status: "AVAILABLE",
      },
    });
    return { camera, folder, imageId: image.id.toString() };
  }

  const transferUrl = (id: string) => `/api/v1/admin/cameras/${id}/ownership-transfer`;
  const today = () => {
    const now = new Date();
    return {
      from: new Date(now.getTime() - DAY_MS).toISOString(),
      to: new Date(now.getTime() + DAY_MS).toISOString(),
    };
  };

  beforeAll(async () => {
    ctx = await createTestApp();
    oldClientId = (await client("Ancien propriétaire")).id;
    newClientId = (await client("Nouveau propriétaire")).id;
    const a = await createUser(ctx.prisma, "ADMIN");
    admin = await signIn(ctx, a.login, a.password, a.phone);
    const s = await createUser(ctx.prisma, "SUPPORT");
    support = await signIn(ctx, s.login, s.password, s.phone);
    oldOwner = await portalUser(oldClientId);
    newOwner = await portalUser(newClientId);

    // SFTPGo n'est pas démarré pour ces tests : ses appels sont observés, pas exécutés.
    const sftpgo = ctx.app.get(SftpgoGateway);
    gateway = {
      resetPassword: jest.spyOn(sftpgo, "resetPassword").mockResolvedValue(undefined),
      setUserEnabled: jest.spyOn(sftpgo, "setUserEnabled").mockResolvedValue(undefined),
      closeConnections: jest.spyOn(sftpgo, "closeConnections").mockResolvedValue(0),
    };
  });

  beforeEach(() => {
    gateway.resetPassword.mockClear().mockResolvedValue(undefined);
    gateway.setUserEnabled.mockClear();
    gateway.closeConnections.mockClear();
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await ctx.close();
  });

  it("transfère, renouvelle le mot de passe et historise l'opération", async () => {
    const { camera } = await cameraWithImage("Portail");
    const res = await admin
      .post(transferUrl(camera.id))
      .send({ toClientId: newClientId, note: "Vente du local", confirm: true })
      .expect(200);

    expect(res.body.camera).toMatchObject({
      id: camera.id,
      clientId: newClientId,
      clientName: "Nouveau propriétaire",
      status: "PENDING",
    });
    expect(res.body.transferAccount.password).toEqual(expect.any(String));
    expect(res.body.transferAccount.password.length).toBeGreaterThanOrEqual(12);
    expect(res.body.transfer).toMatchObject({
      fromClientName: "Ancien propriétaire",
      toClientName: "Nouveau propriétaire",
      note: "Vente du local",
    });
    const delay =
      Date.parse(res.body.transfer.oldImagesDeleteAt) - Date.parse(res.body.transfer.transferredAt);
    expect(delay).toBe(30 * DAY_MS);

    const username = (
      await ctx.prisma.transferAccount.findUniqueOrThrow({
        where: { cameraId: camera.id },
      })
    ).username;
    expect(gateway.resetPassword).toHaveBeenCalledWith(username, res.body.transferAccount.password);
    expect(gateway.setUserEnabled).toHaveBeenCalledWith(username, true);
    expect(gateway.closeConnections).toHaveBeenCalledWith(username);

    // Historisée : transfert, changement d'état et journal d'audit.
    const transfers = await ctx.prisma.cameraOwnershipTransfer.findMany({
      where: { cameraId: camera.id },
    });
    expect(transfers).toHaveLength(1);
    expect(transfers[0]).toMatchObject({ fromClientId: oldClientId, toClientId: newClientId });
    const history = await ctx.prisma.cameraStatusHistory.findFirst({
      where: { cameraId: camera.id },
    });
    expect(history).toMatchObject({
      fromStatus: "ACTIVE",
      toStatus: "PENDING",
      reason: "Transfert de propriété",
    });
    const audit = await ctx.prisma.auditLog.findFirst({
      where: { action: "camera.ownership_transferred", entityId: camera.id },
    });
    expect(audit).toMatchObject({ clientId: newClientId, reason: "Vente du local", success: true });
    expect(JSON.stringify(audit?.details)).not.toContain(res.body.transferAccount.password);

    const list = await support
      .get(`/api/v1/admin/cameras/${camera.id}/ownership-transfers`)
      .expect(200);
    expect(list.body).toEqual([expect.objectContaining({ id: transfers[0]!.id })]);
  });

  it("le nouveau propriétaire ne voit pas les anciennes images ; l'ancien les garde jusqu'à J+30", async () => {
    const { camera, imageId } = await cameraWithImage("Entrepôt");
    await admin
      .post(transferUrl(camera.id))
      .send({ toClientId: newClientId, confirm: true })
      .expect(200);

    // Nouveau propriétaire : la caméra est à lui, sans aucune image.
    const mine = await newOwner.get("/api/v1/portal/cameras").expect(200);
    expect(mine.body).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: camera.id, hasImages: false })]),
    );
    const empty = await newOwner
      .get("/api/v1/portal/images")
      .query({ cameraId: camera.id, ...today() })
      .expect(200);
    expect(empty.body.items).toEqual([]);
    await newOwner.get(`/api/v1/portal/images/${imageId}/content`).expect(404);

    // Ancien propriétaire : la caméra n'est plus dans ses caméras, mais reste consultable.
    const owned = await oldOwner.get("/api/v1/portal/cameras").expect(200);
    expect(owned.body.some((c: { id: string }) => c.id === camera.id)).toBe(false);
    const former = await oldOwner.get("/api/v1/portal/cameras/former").expect(200);
    expect(former.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: camera.id,
          name: "Entrepôt",
          imagesAvailableUntil: expect.any(String),
        }),
      ]),
    );
    const old = await oldOwner
      .get("/api/v1/portal/images")
      .query({ cameraId: camera.id, ...today() })
      .expect(200);
    expect(old.body.items.map((i: { id: string }) => i.id)).toEqual([imageId]);

    // Au-delà de J+30, la caméra n'est plus consultable par l'ancien propriétaire.
    await ctx.prisma.cameraOwnershipTransfer.updateMany({
      where: { cameraId: camera.id },
      data: { oldImagesDeleteAt: new Date(Date.now() - 1000) },
    });
    const expired = await oldOwner.get("/api/v1/portal/cameras/former").expect(200);
    expect(expired.body.some((c: { id: string }) => c.id === camera.id)).toBe(false);
    await oldOwner
      .get("/api/v1/portal/images")
      .query({ cameraId: camera.id, ...today() })
      .expect(404);
  });

  it("le même jour, les images du nouveau propriétaire ont leur propre dossier", async () => {
    const { camera, folder } = await cameraWithImage("Quai");
    await admin
      .post(transferUrl(camera.id))
      .send({ toClientId: newClientId, confirm: true })
      .expect(200);

    const newFolder = await ctx.prisma.dayFolder.create({
      data: {
        clientId: newClientId,
        cameraId: camera.id,
        day: folder.day,
        currentUntil: folder.currentUntil,
        retentionEndsAt: folder.retentionEndsAt,
      },
    });
    expect(newFolder.id).not.toBe(folder.id);
    // Toujours un seul dossier par caméra, client et jour.
    await expect(
      ctx.prisma.dayFolder.create({
        data: {
          clientId: newClientId,
          cameraId: camera.id,
          day: folder.day,
          currentUntil: folder.currentUntil,
          retentionEndsAt: folder.retentionEndsAt,
        },
      }),
    ).rejects.toMatchObject({ code: "P2002" });
  });

  it("une caméra suspendue reste suspendue, compte de transfert bloqué", async () => {
    const { camera } = await cameraWithImage("Toit", "SUSPENDED");
    const res = await admin
      .post(transferUrl(camera.id))
      .send({ toClientId: newClientId, confirm: true })
      .expect(200);
    expect(res.body.camera.status).toBe("SUSPENDED");
    expect(res.body.camera.transferAccount.status).toBe("BLOCKED");
    expect(gateway.setUserEnabled).toHaveBeenCalledWith(expect.any(String), false);
  });

  it("refuse un transfert non confirmé, vers le même client, un client inactif ou inconnu", async () => {
    const { camera } = await cameraWithImage("Accueil");
    await admin.post(transferUrl(camera.id)).send({ toClientId: newClientId }).expect(422);
    await admin.post(transferUrl(camera.id)).send({ confirm: true }).expect(422);

    const same = await admin
      .post(transferUrl(camera.id))
      .send({ toClientId: oldClientId, confirm: true })
      .expect(409);
    expect(same.body.code).toBe("CAMERA_ALREADY_OWNED");

    const inactive = await client("Client désactivé", "DEACTIVATED");
    const res = await admin
      .post(transferUrl(camera.id))
      .send({ toClientId: inactive.id, confirm: true })
      .expect(409);
    expect(res.body.code).toBe("CLIENT_NOT_ACTIVE");

    await admin
      .post(transferUrl(camera.id))
      .send({ toClientId: "00000000-0000-4000-8000-000000000000", confirm: true })
      .expect(404);
    expect(gateway.resetPassword).not.toHaveBeenCalled();
    expect(await ctx.prisma.cameraOwnershipTransfer.count({ where: { cameraId: camera.id } })).toBe(
      0,
    );
  });

  it("SFTPGo indisponible : rien n'est transféré", async () => {
    const { camera } = await cameraWithImage("Parking");
    gateway.resetPassword.mockRejectedValueOnce(new Error("SFTPGo indisponible"));
    const res = await admin
      .post(transferUrl(camera.id))
      .send({ toClientId: newClientId, confirm: true })
      .expect(503);
    expect(res.body.code).toBe("CAMERA_TRANSFER_ACCOUNT_SYNC_FAILED");
    const unchanged = await ctx.prisma.camera.findUniqueOrThrow({ where: { id: camera.id } });
    expect(unchanged).toMatchObject({ clientId: oldClientId, status: "ACTIVE" });
    expect(await ctx.prisma.cameraOwnershipTransfer.count({ where: { cameraId: camera.id } })).toBe(
      0,
    );
  });

  it("réservé aux administrateurs habilités", async () => {
    const { camera } = await cameraWithImage("Bureau");
    await ctx
      .http()
      .post(transferUrl(camera.id))
      .send({ toClientId: newClientId, confirm: true })
      .expect(401);
    await oldOwner
      .post(transferUrl(camera.id))
      .send({ toClientId: newClientId, confirm: true })
      .expect(403);
    await newOwner.get("/api/v1/portal/cameras/former").expect(200);
    await ctx.http().get("/api/v1/portal/cameras/former").expect(401);
  });

  it("client destinataire au maximum de caméras de son offre : transfert refusé (ABO-03)", async () => {
    const full = await client("Client complet");
    const plan = await ctx.prisma.plan.create({
      data: { code: `UNE-CAM-${uid().toUpperCase()}`, name: "Une caméra", maxCameras: 1 },
    });
    await ctx.prisma.subscription.create({
      data: { clientId: full.id, planId: plan.id, status: "ACTIVE", startsAt: new Date() },
    });
    await ctx.prisma.camera.create({
      data: {
        clientId: full.id,
        name: "Déjà là",
        serialNumber: `SN-${uid()}`,
        manufacturer: "HIKVISION",
        status: "ACTIVE",
      },
    });
    const { camera } = await cameraWithImage("Caméra en trop");

    const res = await admin
      .post(transferUrl(camera.id))
      .send({ toClientId: full.id, confirm: true })
      .expect(422);
    expect(res.body.code).toBe("PLAN_CAMERA_LIMIT_REACHED");
    expect(res.body.message).toContain("Une caméra");
    const unchanged = await ctx.prisma.camera.findUniqueOrThrow({ where: { id: camera.id } });
    expect(unchanged.clientId).toBe(oldClientId);
    expect(gateway.resetPassword).not.toHaveBeenCalled();
  });
});
