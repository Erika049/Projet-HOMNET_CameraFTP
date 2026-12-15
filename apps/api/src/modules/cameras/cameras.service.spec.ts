import { ConflictException, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { CameraItem } from "@camera-ftp/shared";
import type { PrismaService } from "../../database/prisma.service";
import type { AuditService } from "../audit/audit.service";
import type { CamerasPresenter } from "./cameras.presenter";
import type { CameraTransferAccountsService } from "./camera-transfer-accounts.service";
import type { CamerasRepository } from "./cameras.repository";
import { CamerasService } from "./cameras.service";
import type { CameraRecord, PortalCameraRecord } from "./cameras.types";

const CAMERA_ID = "6f1c2a10-0f4a-4d1e-8b37-1a2b3c4d5e02";
const CLIENT_ID = "b4f2c1d8-2f1a-4f6c-9d3e-7a1b2c3d4e5f";
const RECORD = { id: CAMERA_ID, clientId: CLIENT_ID } as unknown as CameraRecord;
const ITEM: CameraItem = {
  id: CAMERA_ID,
  clientId: CLIENT_ID,
  clientName: "Client dÃ©mo",
  name: "EntrÃ©e",
  serialNumber: "DEMO-CAM-03",
  manufacturer: "HIKVISION",
  model: null,
  location: "Portail",
  resolutionWidth: 2560,
  resolutionHeight: 1440,
  transferProtocol: "SFTP",
  status: "PENDING",
  captureIntervalSeconds: 3,
  lastReceivedAt: null,
  imagesCount: 0,
  transferAccount: {
    username: "cam-0123456789abcdef01234567",
    homeDir: `/srv/sftpgo/data/cameras/${CAMERA_ID}`,
    status: "ACTIVE",
    passwordSetAt: "2026-12-14T08:00:00.000Z",
    lastLoginAt: null,
    createdAt: "2026-12-14T08:00:00.000Z",
    updatedAt: "2026-12-14T08:00:00.000Z",
  },
  createdAt: "2026-12-14T08:00:00.000Z",
  updatedAt: "2026-12-14T08:00:00.000Z",
};

function duplicateSerial(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
    code: "P2002",
    clientVersion: "6.16.0",
    meta: { target: ["serial_number"] },
  });
}

describe("CamerasService", () => {
  const repository = {
    list: jest.fn(),
    findDetail: jest.fn(),
    findPortalCameras: jest.fn(),
    findClient: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateStatus: jest.fn(),
  };
  const presenter = {
    present: jest.fn(),
    presentPortal: jest.fn(),
  };
  const transferAccounts = {
    provision: jest.fn(),
    synchronize: jest.fn(),
    remove: jest.fn(),
  };
  const tx = {
    cameraOwnershipTransfer: { create: jest.fn().mockResolvedValue({}) },
    camera: { update: jest.fn().mockResolvedValue({}) },
  };
  const prisma = {
    $transaction: jest.fn((fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    cameraOwnershipTransfer: { findMany: jest.fn().mockResolvedValue([]) },
    subscription: { findFirst: jest.fn().mockResolvedValue(null) },
    camera: { count: jest.fn().mockResolvedValue(0) },
  };
  const audit = { record: jest.fn().mockResolvedValue("ref-1"), recordSafely: jest.fn() };
  const transferAccount = {
    username: "cam-0123456789abcdef01234567",
    password: "secret",
    homeDir: `/srv/sftpgo/data/cameras/${CAMERA_ID}`,
  };
  let service: CamerasService;

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.$transaction.mockImplementation((fn: (client: typeof tx) => Promise<unknown>) => fn(tx));
    tx.cameraOwnershipTransfer.create.mockResolvedValue({});
    tx.camera.update.mockResolvedValue({});
    service = new CamerasService(
      repository as unknown as CamerasRepository,
      presenter as unknown as CamerasPresenter,
      transferAccounts as unknown as CameraTransferAccountsService,
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );
    presenter.present.mockReturnValue(ITEM);
    prisma.subscription.findFirst.mockResolvedValue(null);
    prisma.camera.count.mockResolvedValue(0);
    repository.findClient.mockResolvedValue({
      id: CLIENT_ID,
      name: "Client dÃ©mo",
      status: "ACTIVE",
    });
    transferAccounts.provision.mockResolvedValue({
      record: {
        username: transferAccount.username,
        homeDir: transferAccount.homeDir,
        status: "ACTIVE",
      },
      credentials: transferAccount,
    });
  });

  it("crÃ©e une camÃ©ra en normalisant le numÃ©ro de sÃ©rie et les valeurs par dÃ©faut", async () => {
    repository.findClient.mockResolvedValue({
      id: CLIENT_ID,
      name: "Client démo",
      status: "ACTIVE",
    });
    repository.create.mockResolvedValue(RECORD);

    const result = await service.create({
      clientId: CLIENT_ID,
      name: "EntrÃ©e",
      serialNumber: " demo-cam-03 ",
      manufacturer: "HIKVISION",
      location: "Portail",
      resolutionWidth: 2560,
      resolutionHeight: 1440,
    });

    expect(repository.create).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        serialNumber: "DEMO-CAM-03",
        protocol: "SFTP",
        captureIntervalSeconds: 3,
      }),
      expect.objectContaining({ username: transferAccount.username }),
    );
    expect(result).toEqual({ camera: ITEM, transferAccount });
  });

  it("refuse une camÃ©ra si le client est inconnu", async () => {
    repository.findClient.mockResolvedValue(null);

    await expect(
      service.create({
        clientId: CLIENT_ID,
        name: "EntrÃ©e",
        serialNumber: "DEMO-CAM-03",
        manufacturer: "HIKVISION",
        location: "Portail",
        resolutionWidth: 2560,
        resolutionHeight: 1440,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("signale un numÃ©ro de sÃ©rie dÃ©jÃ  utilisÃ©", async () => {
    repository.findClient.mockResolvedValue({
      id: CLIENT_ID,
      name: "Client démo",
      status: "ACTIVE",
    });
    repository.create.mockRejectedValue(duplicateSerial());

    await expect(
      service.create({
        clientId: CLIENT_ID,
        name: "EntrÃ©e",
        serialNumber: "DEMO-CAM-03",
        manufacturer: "HIKVISION",
        location: "Portail",
        resolutionWidth: 2560,
        resolutionHeight: 1440,
      }),
    ).rejects.toMatchObject({ response: { code: "CAMERA_SERIAL_CONFLICT" } });
  });

  it("refuse la modification d'une camÃ©ra absente", async () => {
    repository.findDetail.mockResolvedValue(null);

    await expect(service.update(CAMERA_ID, { name: "Nouveau" })).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it("liste uniquement les camÃ©ras du client pour le portail", async () => {
    const records = [{} as PortalCameraRecord];
    repository.findPortalCameras.mockResolvedValue(records);
    presenter.presentPortal.mockReturnValue({
      id: CAMERA_ID,
      name: "EntrÃ©e",
      location: "Portail",
      status: "pending",
      frequencySeconds: 3,
      lastImageAt: null,
      hasImages: false,
    });

    const result = await service.portalList(CLIENT_ID);

    expect(repository.findPortalCameras).toHaveBeenCalledWith(CLIENT_ID);
    expect(result).toHaveLength(1);
  });

  it("traduit un conflit sans cible connue", async () => {
    repository.findClient.mockResolvedValue({
      id: CLIENT_ID,
      name: "Client démo",
      status: "ACTIVE",
    });
    repository.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
        code: "P2002",
        clientVersion: "6.16.0",
        meta: { target: ["unknown"] },
      }),
    );

    await expect(
      service.create({
        clientId: CLIENT_ID,
        name: "EntrÃ©e",
        serialNumber: "DEMO-CAM-03",
        manufacturer: "HIKVISION",
        location: "Portail",
        resolutionWidth: 2560,
        resolutionHeight: 1440,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("refuse la création quand le nombre de caméras de l'offre est atteint", async () => {
    prisma.subscription.findFirst.mockResolvedValue({
      plan: { name: "Standard", maxCameras: 2, minCaptureIntervalSec: 3 },
    });
    prisma.camera.count.mockResolvedValue(2);

    const error = await service
      .create({
        clientId: CLIENT_ID,
        name: "EntrÃ©e",
        serialNumber: "DEMO-CAM-04",
        manufacturer: "HIKVISION",
        location: "Portail",
        resolutionWidth: 1920,
        resolutionHeight: 1080,
      })
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "CAMERA_COUNT_QUOTA_EXCEEDED" });
    expect(transferAccounts.provision).not.toHaveBeenCalled();
  });

  it("refuse un intervalle de capture inférieur au minimum de l'offre", async () => {
    prisma.subscription.findFirst.mockResolvedValue({
      plan: { name: "Premium", maxCameras: null, minCaptureIntervalSec: 5 },
    });

    const error = await service
      .create({
        clientId: CLIENT_ID,
        name: "EntrÃ©e",
        serialNumber: "DEMO-CAM-05",
        manufacturer: "HIKVISION",
        location: "Portail",
        resolutionWidth: 1920,
        resolutionHeight: 1080,
        captureIntervalSeconds: 1,
      })
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "CAMERA_INTERVAL_QUOTA_EXCEEDED" });
    expect(transferAccounts.provision).not.toHaveBeenCalled();
  });

  it("applique la même limite d'intervalle à la modification", async () => {
    prisma.subscription.findFirst.mockResolvedValue({
      plan: { name: "Premium", maxCameras: null, minCaptureIntervalSec: 5 },
    });
    repository.findDetail.mockResolvedValue(RECORD);

    const error = await service
      .update(CAMERA_ID, { captureIntervalSeconds: 2 })
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "CAMERA_INTERVAL_QUOTA_EXCEEDED" });
    expect(repository.update).not.toHaveBeenCalled();
  });

  describe("transferOwnership (CON-08)", () => {
    const TARGET_ID = "c9e8d7f6-a5b4-4321-9876-123456789abc";
    const ACTOR = { id: "admin-1", role: "SUPER_ADMIN", displayName: "Admin", clientId: null };
    const META = { ip: null, userAgent: "test", requestId: null };
    const cameraWithClient = {
      ...RECORD,
      name: "Entrée",
      clientId: CLIENT_ID,
      client: { id: CLIENT_ID, name: "Client A", status: "ACTIVE" },
    } as unknown as CameraRecord;

    it("crée le transfert, rebascule la caméra et audite", async () => {
      repository.findDetail.mockResolvedValue(cameraWithClient);
      repository.findClient.mockResolvedValue({ id: TARGET_ID, name: "Client B", status: "ACTIVE" });
      presenter.present.mockReturnValue(ITEM);

      await service.transferOwnership(ACTOR as never, CAMERA_ID, { toClientId: TARGET_ID }, META as never);

      expect(tx.cameraOwnershipTransfer.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          cameraId: CAMERA_ID,
          fromClientId: CLIENT_ID,
          toClientId: TARGET_ID,
          performedById: "admin-1",
        }),
      });
      expect(tx.camera.update).toHaveBeenCalledWith({
        where: { id: CAMERA_ID },
        data: { clientId: TARGET_ID },
      });
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: "camera.transfer", clientId: TARGET_ID }),
      );
    });

    it("refuse le transfert vers le même client", async () => {
      repository.findDetail.mockResolvedValue(cameraWithClient);
      await expect(
        service.transferOwnership(ACTOR as never, CAMERA_ID, { toClientId: CLIENT_ID }, META as never),
      ).rejects.toMatchObject({ code: "CAMERA_TRANSFER_SAME_CLIENT" });
    });

    it("refuse un client destinataire inactif", async () => {
      repository.findDetail.mockResolvedValue(cameraWithClient);
      repository.findClient.mockResolvedValue({ id: TARGET_ID, name: "Client B", status: "DEACTIVATED" });
      await expect(
        service.transferOwnership(ACTOR as never, CAMERA_ID, { toClientId: TARGET_ID }, META as never),
      ).rejects.toMatchObject({ code: "CAMERA_TRANSFER_CLIENT_INACTIVE" });
    });

    it("refuse une caméra sans client", async () => {
      repository.findDetail.mockResolvedValue({ ...cameraWithClient, clientId: null });
      await expect(
        service.transferOwnership(ACTOR as never, CAMERA_ID, { toClientId: TARGET_ID }, META as never),
      ).rejects.toMatchObject({ code: "CAMERA_NOT_ATTACHED" });
    });
  });
});
