import { HttpException } from "@nestjs/common";
import type { AuthUser } from "../identity/auth.decorators";
import type { AuditService } from "../audit/audit.service";
import type { NotificationsService } from "../notifications/notifications.service";
import type { PlatformSettingsService } from "../../common/settings/platform-settings.service";
import type { PrismaService } from "../../database/prisma.service";
import type { CameraTransferAccountsService } from "../cameras/camera-transfer-accounts.service";
import type { ExportJobQueue } from "../exports/export-job.queue";
import { AdminConsoleService } from "./admin.service";

const ACTOR: AuthUser = {
  id: "admin-1",
  login: "admin",
  displayName: "Admin",
  role: "ADMIN",
  clientId: null,
  mustChangePassword: false,
};
const META = { ip: "127.0.0.1", userAgent: "jest", requestId: "request-1" };
const ID = "11111111-2222-4333-8444-555555555555";
const CLIENT_ID = "3d0f0a34-4a8a-4e9d-b9c4-9e6d8f2c4b11";
const DAY_MS = 86_400_000;

function protectionRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: ID,
    clientId: CLIENT_ID,
    cameraId: null,
    status: "REQUESTED",
    periodStart: new Date("2026-01-01T00:00:00.000Z"),
    periodEnd: new Date("2026-01-31T00:00:00.000Z"),
    incidentReference: "INC-001",
    reason: "Incident test",
    protectedUntil: null,
    isPaid: false,
    renewalRequested: false,
    renewalCount: 0,
    validatedAt: null,
    liftedAt: null,
    liftReason: null,
    ...overrides,
  };
}

function createPrismaMock() {
  return {
    evidenceProtection: {
      findUnique: jest.fn(),
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findMany: jest.fn().mockResolvedValue([]),
    },
  };
}

function createService(prisma: ReturnType<typeof createPrismaMock>) {
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const notifications = { notify: jest.fn() };
  const settings = { get: jest.fn(), list: jest.fn() };
  const service = new AdminConsoleService(
    prisma as unknown as PrismaService,
    audit as unknown as AuditService,
    notifications as unknown as NotificationsService,
    settings as unknown as PlatformSettingsService,
    {} as unknown as CameraTransferAccountsService,
    {} as unknown as ExportJobQueue,
  );
  return { service, audit };
}

describe("AdminConsoleService — protections des preuves (CON-06)", () => {
  beforeEach(() => jest.clearAllMocks());

  describe("reviewEvidence — validation", () => {
    it("active la protection avec durée et paiement, et trace l'audit", async () => {
      const prisma = createPrismaMock();
      prisma.evidenceProtection.findUnique.mockResolvedValue(protectionRecord());
      const { service, audit } = createService(prisma);

      await service.reviewEvidence(ACTOR, ID, "ACTIVE", null, META, {
        protectedDays: 90,
        isPaid: true,
      });

      const update = prisma.evidenceProtection.update.mock.calls[0]![0];
      expect(update.where).toEqual({ id: ID });
      expect(update.data.status).toBe("ACTIVE");
      expect(update.data.validatedById).toBe(ACTOR.id);
      expect(update.data.isPaid).toBe(true);
      const expectedUntil = update.data.validatedAt.getTime() + 90 * DAY_MS;
      expect(update.data.protectedUntil.getTime()).toBe(expectedUntil);

      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "evidence.validated",
          clientId: CLIENT_ID,
        }),
      );
    });

    it("applique 30 jours par défaut quand aucune option n'est fournie", async () => {
      const prisma = createPrismaMock();
      prisma.evidenceProtection.findUnique.mockResolvedValue(protectionRecord());
      const { service } = createService(prisma);

      await service.reviewEvidence(ACTOR, ID, "ACTIVE", null, META);

      const data = prisma.evidenceProtection.update.mock.calls[0]![0].data;
      expect(data.isPaid).toBe(false);
      expect(data.protectedUntil.getTime() - data.validatedAt.getTime()).toBe(30 * DAY_MS);
    });

    it("rejette une demande déjà traitée", async () => {
      const prisma = createPrismaMock();
      prisma.evidenceProtection.findUnique.mockResolvedValue(
        protectionRecord({ status: "ACTIVE" }),
      );
      const { service } = createService(prisma);

      await expect(
        service.reviewEvidence(ACTOR, ID, "ACTIVE", null, META),
      ).rejects.toBeInstanceOf(HttpException);
      expect(prisma.evidenceProtection.update).not.toHaveBeenCalled();
    });

    it("exige un motif pour un refus", async () => {
      const prisma = createPrismaMock();
      prisma.evidenceProtection.findUnique.mockResolvedValue(protectionRecord());
      const { service } = createService(prisma);

      await expect(
        service.reviewEvidence(ACTOR, ID, "REJECTED", "  ", META),
      ).rejects.toBeInstanceOf(HttpException);
      expect(prisma.evidenceProtection.update).not.toHaveBeenCalled();
    });
  });

  describe("renewEvidence", () => {
    it("prolonge depuis protectedUntil et remet le compteur à zéro", async () => {
      const future = new Date(Date.now() + 10 * DAY_MS);
      const prisma = createPrismaMock();
      prisma.evidenceProtection.findUnique.mockResolvedValue(
        protectionRecord({
          status: "ACTIVE",
          renewalRequested: true,
          protectedUntil: future,
        }),
      );
      const { service, audit } = createService(prisma);

      await service.renewEvidence(ACTOR, ID, 60, META);

      const data = prisma.evidenceProtection.update.mock.calls[0]![0].data;
      expect(data.protectedUntil.getTime()).toBe(future.getTime() + 60 * DAY_MS);
      expect(data.renewalRequested).toBe(false);
      expect(data.renewalCount).toEqual({ increment: 1 });
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: "evidence.renewed" }),
      );
    });

    it("prolonge depuis maintenant si la protection est déjà échue", async () => {
      const prisma = createPrismaMock();
      prisma.evidenceProtection.findUnique.mockResolvedValue(
        protectionRecord({
          status: "ACTIVE",
          renewalRequested: true,
          protectedUntil: new Date(Date.now() - DAY_MS),
        }),
      );
      const { service } = createService(prisma);
      const before = Date.now();

      await service.renewEvidence(ACTOR, ID, 30, META);

      const data = prisma.evidenceProtection.update.mock.calls[0]![0].data;
      const delta = data.protectedUntil.getTime() - before;
      expect(delta).toBeGreaterThanOrEqual(30 * DAY_MS - 1000);
      expect(delta).toBeLessThanOrEqual(30 * DAY_MS + 2000);
    });

    it("refuse si aucun renouvellement n'est demandé", async () => {
      const prisma = createPrismaMock();
      prisma.evidenceProtection.findUnique.mockResolvedValue(
        protectionRecord({ status: "ACTIVE", renewalRequested: false }),
      );
      const { service } = createService(prisma);

      await expect(service.renewEvidence(ACTOR, ID, 30, META)).rejects.toBeInstanceOf(
        HttpException,
      );
      expect(prisma.evidenceProtection.update).not.toHaveBeenCalled();
    });
  });

  describe("liftEvidence", () => {
    it("passe LIFTED avec motif et horodatage", async () => {
      const prisma = createPrismaMock();
      prisma.evidenceProtection.findUnique.mockResolvedValue(
        protectionRecord({ status: "ACTIVE" }),
      );
      const { service, audit } = createService(prisma);

      await service.liftEvidence(ACTOR, ID, "Fin d'enquête", META);

      const data = prisma.evidenceProtection.update.mock.calls[0]![0].data;
      expect(data.status).toBe("LIFTED");
      expect(data.liftReason).toBe("Fin d'enquête");
      expect(data.liftedAt).toBeInstanceOf(Date);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: "evidence.lifted", reason: "Fin d'enquête" }),
      );
    });

    it("refuse de lever une protection non active", async () => {
      const prisma = createPrismaMock();
      prisma.evidenceProtection.findUnique.mockResolvedValue(
        protectionRecord({ status: "EXPIRED" }),
      );
      const { service } = createService(prisma);

      await expect(service.liftEvidence(ACTOR, ID, "motif", META)).rejects.toBeInstanceOf(
        HttpException,
      );
    });
  });

  describe("expireProtections", () => {
    it("expire uniquement les protections ACTIVE échues, une par une", async () => {
      const prisma = createPrismaMock();
      prisma.evidenceProtection.findMany.mockResolvedValue([
        { id: ID, clientId: CLIENT_ID },
      ]);
      const { service, audit } = createService(prisma);

      const count = await service.expireProtections(new Date("2026-06-01T00:00:00.000Z"));

      expect(count).toBe(1);
      expect(prisma.evidenceProtection.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { status: "ACTIVE", protectedUntil: { lte: expect.any(Date) } },
        }),
      );
      expect(prisma.evidenceProtection.updateMany).toHaveBeenCalledWith({
        where: { id: ID, status: "ACTIVE" },
        data: { status: "EXPIRED" },
      });
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: "evidence.expired" }),
      );
    });

    it("ne trace pas d'audit si la protection a été traitée entre-temps", async () => {
      const prisma = createPrismaMock();
      prisma.evidenceProtection.findMany.mockResolvedValue([
        { id: ID, clientId: CLIENT_ID },
      ]);
      prisma.evidenceProtection.updateMany.mockResolvedValue({ count: 0 });
      const { service, audit } = createService(prisma);

      await service.expireProtections();

      expect(audit.record).not.toHaveBeenCalled();
    });
  });
});
