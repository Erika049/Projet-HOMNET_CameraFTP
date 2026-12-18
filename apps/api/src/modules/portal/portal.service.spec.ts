import { HttpException, HttpStatus } from "@nestjs/common";
import type { AuthUser } from "../identity/auth.decorators";
import type { AuditService } from "../audit/audit.service";
import type { PlatformSettingsService } from "../../common/settings/platform-settings.service";
import type { MinioStorageService } from "../../storage/minio-storage.service";
import type { PortalPresenter } from "./portal.presenter";
import type { PortalRepository } from "./portal.repository";
import type { NotificationsService } from "../notifications/notifications.service";
import { PortalService } from "./portal.service";

const CLIENT_ID = "3d0f0a34-4a8a-4e9d-b9c4-9e6d8f2c4b11";
const CAMERA_ID = "6f1c2a10-0f4a-4d1e-8b37-1a2b3c4d5e02";
const USER: AuthUser = {
  id: "user-1",
  login: "client-demo",
  displayName: "Client démo",
  role: "CLIENT",
  clientId: CLIENT_ID,
  mustChangePassword: false,
};
const META = { ip: "127.0.0.1", userAgent: "jest", requestId: "request-1" };

const PLAN = {
  code: "premium",
  name: "Premium",
  maxCameras: 10,
  minCaptureIntervalSec: 1,
  maxStoredVideos: 50,
  maxConcurrentVideoJobs: 2,
  retentionDays: 7,
  extendedRetentionDays: 30,
  storageQuotaBytes: 500n * 1024n ** 3n,
  maxImageWidth: 1920,
  maxImageHeight: 1080,
  supportChannels: ["EMAIL", "PHONE"],
};

function subscriptionRecord() {
  return {
    plan: PLAN,
    status: "ACTIVE",
    startsAt: new Date("2026-01-01T00:00:00.000Z"),
    endsAt: new Date("2027-01-01T00:00:00.000Z"),
  };
}

function createRepositoryMock() {
  return {
    findLatestSubscription: jest.fn(),
    countExportsSince: jest.fn(),
    findCamera: jest.fn(),
    countImagesInPeriod: jest.fn(),
    createExport: jest.fn(),
    createProtection: jest.fn(),
    findImagesForDownload: jest.fn(),
    findProtection: jest.fn(),
    requestProtectionRenewal: jest.fn(),
    findExport: jest.fn(),
    findProfile: jest.fn(),
  };
}

function createService(repository: ReturnType<typeof createRepositoryMock>) {
  const presenter = {
    presentExport: jest.fn((record: unknown) => record),
    presentProtection: jest.fn((record: unknown) => record),
    presentOffer: jest.fn((record: unknown) => record),
    presentProfile: jest.fn(() => ({
      id: USER.id,
      displayName: "Client démo",
      clientName: "Client Démo SARL",
      initials: "CD",
      accountType: "Client CLI-001",
    })),
    imageFileName: jest.fn(() => "image.jpg"),
    archiveFileName: jest.fn(() => "images.zip"),
  };
  const storage = {
    downloadLink: jest.fn(),
    putObject: jest.fn(),
  };
  const audit = { recordSafely: jest.fn() };
  const notifications = { notify: jest.fn() };
  const settings = { getString: jest.fn(async (_key: string, fallback: string) => fallback) };

  return {
    service: new PortalService(
      repository as unknown as PortalRepository,
      presenter as unknown as PortalPresenter,
      storage as unknown as MinioStorageService,
      audit as unknown as AuditService,
      settings as unknown as PlatformSettingsService,
      notifications as unknown as NotificationsService,
    ),
    settings,
    presenter,
    storage,
    audit,
  };
}

async function expectHttpError(
  action: () => Promise<unknown>,
  status: HttpStatus,
  code: string,
): Promise<void> {
  try {
    await action();
    throw new Error("Une erreur métier était attendue.");
  } catch (error) {
    expect(error).toBeInstanceOf(HttpException);
    const exception = error as HttpException;
    expect(exception.getStatus()).toBe(status);
    expect(exception.getResponse()).toMatchObject({ code });
  }
}

describe("PortalService", () => {
  const repository = createRepositoryMock();
  const { service, presenter, storage, audit, settings } = createService(repository);

  beforeEach(() => {
    jest.clearAllMocks();
    repository.findLatestSubscription.mockResolvedValue(subscriptionRecord());
  });

  it("joint au profil les coordonnées du support issues des paramètres", async () => {
    repository.findProfile.mockResolvedValue({ id: USER.id, clientId: CLIENT_ID, client: {} });
    settings.getString.mockImplementation(async (key: string) =>
      key === "platform.support_email" ? "support@homnet.cm" : "+237 6 90 00 00 00",
    );

    const profile = await service.profile(USER);

    expect(profile.support).toEqual({ email: "support@homnet.cm", phone: "+237 6 90 00 00 00" });
    expect(profile.clientName).toBe("Client Démo SARL");
  });

  it("renvoie un support vide quand les paramètres ne sont pas renseignés", async () => {
    repository.findProfile.mockResolvedValue({ id: USER.id, clientId: CLIENT_ID, client: {} });
    settings.getString.mockImplementation(async (_key: string, fallback: string) => fallback);

    const profile = await service.profile(USER);

    expect(profile.support).toEqual({ email: null, phone: null });
  });

  it("refuse une caméra qui n'appartient pas au client", async () => {
    repository.findCamera.mockResolvedValue(null);

    await expectHttpError(
      () =>
        service.createExport(CLIENT_ID, USER, META, {
          cameraId: CAMERA_ID,
          from: new Date().toISOString(),
          to: new Date().toISOString(),
          reason: "Assurance",
        }),
      HttpStatus.NOT_FOUND,
      "CAMERA_NOT_FOUND",
    );
  });

  it("refuse une période antérieure à 90 jours", async () => {
    repository.findCamera.mockResolvedValue({ id: CAMERA_ID, name: "Grue" });
    const from = new Date(Date.now() - 100 * 86_400_000);

    await expectHttpError(
      () =>
        service.createExport(CLIENT_ID, USER, META, {
          cameraId: CAMERA_ID,
          from: from.toISOString(),
          to: new Date().toISOString(),
          reason: "Assurance",
        }),
      HttpStatus.UNPROCESSABLE_ENTITY,
      "PERIOD_OUT_OF_RANGE",
    );
    expect(repository.countImagesInPeriod).not.toHaveBeenCalled();
  });

  it("refuse une période sans image disponible", async () => {
    repository.findCamera.mockResolvedValue({ id: CAMERA_ID, name: "Grue" });
    repository.countImagesInPeriod.mockResolvedValue(0);

    await expectHttpError(
      () =>
        service.createExport(CLIENT_ID, USER, META, {
          cameraId: CAMERA_ID,
          from: new Date(Date.now() - 3_600_000).toISOString(),
          to: new Date().toISOString(),
          reason: "Assurance",
        }),
      HttpStatus.UNPROCESSABLE_ENTITY,
      "NO_IMAGES_IN_PERIOD",
    );
  });

  it("crée une demande d'export en attente de validation", async () => {
    repository.findCamera.mockResolvedValue({ id: CAMERA_ID, name: "Grue" });
    repository.countImagesInPeriod.mockResolvedValue(12);
    const record = {
      id: "export-1",
      cameraId: CAMERA_ID,
      camera: { name: "Grue" },
      periodStart: new Date(Date.now() - 3_600_000),
      periodEnd: new Date(),
      reason: "Assurance",
      status: "pending_validation",
    };
    repository.createExport.mockResolvedValue(record);

    const result = await service.createExport(CLIENT_ID, USER, META, {
      cameraId: CAMERA_ID,
      from: record.periodStart.toISOString(),
      to: record.periodEnd.toISOString(),
      reason: record.reason,
    });

    expect(result).toBe(record);
    expect(repository.createExport).toHaveBeenCalledWith({
      clientId: CLIENT_ID,
      cameraId: CAMERA_ID,
      requestedById: USER.id,
      periodStart: expect.any(Date),
      periodEnd: expect.any(Date),
      reason: "Assurance",
    });
    expect(audit.recordSafely).toHaveBeenCalledWith(
      expect.objectContaining({ action: "export.requested", clientId: CLIENT_ID }),
    );
  });

  it("limite mensuelle d'exports atteinte : refusée avant toute création (ABO-03)", async () => {
    repository.findCamera.mockResolvedValue({ id: CAMERA_ID, name: "Grue" });
    repository.findLatestSubscription.mockResolvedValue({
      ...subscriptionRecord(),
      plan: { ...PLAN, maxExportsPerMonth: 2 },
    });
    repository.countExportsSince.mockResolvedValue(2);

    await expectHttpError(
      () =>
        service.createExport(CLIENT_ID, USER, META, {
          cameraId: CAMERA_ID,
          from: new Date(Date.now() - 3_600_000).toISOString(),
          to: new Date().toISOString(),
          reason: "Assurance",
        }),
      HttpStatus.UNPROCESSABLE_ENTITY,
      "EXPORT_MONTHLY_LIMIT",
    );
    expect(repository.createExport).not.toHaveBeenCalled();
  });

  it("refuse un téléchargement contenant des images inconnues", async () => {
    repository.findImagesForDownload.mockResolvedValue([]);

    await expectHttpError(
      () => service.downloadImages(CLIENT_ID, USER.id, META, ["1"]),
      HttpStatus.NOT_FOUND,
      "IMAGE_NOT_FOUND",
    );
  });

  it("refuse une sélection dépassant 100 Mo", async () => {
    repository.findImagesForDownload.mockResolvedValue([
      {
        id: 1n,
        objectKey: "clients/client/image.jpg",
        sizeBytes: 100 * 1024 * 1024 + 1,
        camera: { name: "Grue" },
        format: "JPEG",
        capturedAt: new Date(),
      },
    ]);

    await expectHttpError(
      () => service.downloadImages(CLIENT_ID, USER.id, META, ["1"]),
      HttpStatus.UNPROCESSABLE_ENTITY,
      "DOWNLOAD_TOO_LARGE",
    );
  });

  it("retourne un lien présigné pour une image seule", async () => {
    const image = {
      id: 1n,
      objectKey: "clients/client/image.jpg",
      sizeBytes: 120_000,
      camera: { name: "Grue" },
      format: "JPEG",
      capturedAt: new Date(),
    };
    const link = { url: "https://minio/image.jpg", expiresAt: new Date().toISOString() };
    repository.findImagesForDownload.mockResolvedValue([image]);
    storage.downloadLink.mockResolvedValue(link);

    await expect(service.downloadImages(CLIENT_ID, USER.id, META, ["1"])).resolves.toBe(link);
    expect(storage.downloadLink).toHaveBeenCalledWith(image.objectKey, "image.jpg");
    expect(audit.recordSafely).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "file.link_issued",
        metadata: { kind: "image", count: 1 },
      }),
    );
  });

  it("refuse le renouvellement d'une protection non active", async () => {
    repository.findProtection.mockResolvedValue({
      id: "protection-1",
      status: "REQUESTED",
      renewalRequested: false,
    });

    await expectHttpError(
      () => service.renewProtection(CLIENT_ID, "protection-1", USER, META),
      HttpStatus.UNPROCESSABLE_ENTITY,
      "PROTECTION_NOT_RENEWABLE",
    );
    expect(repository.requestProtectionRenewal).not.toHaveBeenCalled();
  });

  it("refuse le téléchargement d'un export non prêt", async () => {
    repository.findExport.mockResolvedValue({
      id: "export-1",
      status: "REQUESTED",
      objectKey: null,
    });

    await expectHttpError(
      () => service.downloadExport(CLIENT_ID, "export-1", USER.id, META),
      HttpStatus.NOT_FOUND,
      "EXPORT_NOT_READY",
    );
  });

  it("présente l'offre courante", async () => {
    const subscription = subscriptionRecord();
    repository.findLatestSubscription.mockResolvedValue(subscription);
    repository.countExportsSince.mockResolvedValue(2);

    await expect(service.offer(CLIENT_ID)).resolves.toBe(subscription);
    expect(presenter.presentOffer).toHaveBeenCalledWith(subscription, 2);
    // Compté depuis le 1er du mois à minuit, heure de Douala.
    const since: Date = repository.countExportsSince.mock.calls[0][1];
    expect(new Date(since.getTime() + 3_600_000).toISOString()).toMatch(
      /^\d{4}-\d{2}-01T00:00:00\.000Z$/,
    );
  });
});
