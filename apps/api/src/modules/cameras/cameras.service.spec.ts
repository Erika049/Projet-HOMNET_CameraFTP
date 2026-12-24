import { ConflictException, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { CameraItem } from "@camera-ftp/shared";
import type { AuditService } from "../audit/audit.service";
import type { AuthUser } from "../identity/auth.decorators";
import type { PrismaService } from "../../database/prisma.service";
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
    transferOwnership: jest.fn(),
    listOwnershipTransfers: jest.fn(),
    findFormerCameras: jest.fn(),
  };
  const presenter = {
    present: jest.fn(),
    presentPortal: jest.fn(),
    presentTransfer: jest.fn(),
    presentFormer: jest.fn(),
  };
  const transferAccounts = {
    provision: jest.fn(),
    synchronize: jest.fn(),
    remove: jest.fn(),
    applyProtocol: jest.fn(),
    rotateForTransfer: jest.fn(),
  };
  const audit = { record: jest.fn() };
  const prisma = {
    subscription: { findFirst: jest.fn().mockResolvedValue(null) },
    camera: { count: jest.fn().mockResolvedValue(0) },
  };
  const tx = {
    cameraOwnershipTransfer: { create: jest.fn().mockResolvedValue({}) },
    camera: { update: jest.fn().mockResolvedValue({}) },
  };
  const prisma = {
    $transaction: jest.fn((fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    cameraOwnershipTransfer: { findMany: jest.fn().mockResolvedValue([]) },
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
      audit as unknown as AuditService,
      prisma as unknown as PrismaService,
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

  describe("changement de protocole (PH-24)", () => {
    const account = { username: "cam7i5e2xrmz", homeDir: "/srv/cam" };
    const existing = {
      ...RECORD,
      protocol: "FTP",
      transferAccount: account,
    } as unknown as CameraRecord;

    it("applique le protocole au compte de transfert avant de l'enregistrer", async () => {
      repository.findDetail.mockResolvedValue(existing);
      repository.update.mockResolvedValue(RECORD);
      const order: string[] = [];
      transferAccounts.applyProtocol.mockImplementation(async () => order.push("sftpgo"));
      repository.update.mockImplementation(async () => {
        order.push("base");
        return RECORD;
      });

      await service.update(CAMERA_ID, { transferProtocol: "FTPS" });
      expect(transferAccounts.applyProtocol).toHaveBeenCalledWith(CAMERA_ID, account, "FTPS");
      expect(order).toEqual(["sftpgo", "base"]);
    });

    it("SFTPGo indisponible : 503 et protocole inchangé en base", async () => {
      repository.findDetail.mockResolvedValue(existing);
      transferAccounts.applyProtocol.mockRejectedValue(new Error("SFTPGo indisponible"));

      await expect(service.update(CAMERA_ID, { transferProtocol: "SFTP" })).rejects.toMatchObject({
        response: { code: "CAMERA_TRANSFER_ACCOUNT_SYNC_FAILED" },
      });
      expect(repository.update).not.toHaveBeenCalled();
    });

    it("protocole inchangé ou autre champ : le compte n'est pas touché", async () => {
      repository.findDetail.mockResolvedValue(existing);
      repository.update.mockResolvedValue(RECORD);
      await service.update(CAMERA_ID, { transferProtocol: "FTP", name: "Grue" });
      await service.update(CAMERA_ID, { name: "Grue" });
      expect(transferAccounts.applyProtocol).not.toHaveBeenCalled();
    });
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

  describe("transferOwnership (CAM-07)", () => {
    const NEW_CLIENT_ID = "c5a3d2e9-3a2b-4c7d-8e4f-8b2c3d4e5f60";
    const ADMIN = { id: "admin-1", role: "ADMIN", displayName: "Admin HOMNET" } as AuthUser;
    const META = { ip: "127.0.0.1", userAgent: "jest", requestId: null };
    const ACCOUNT = { username: transferAccount.username, homeDir: transferAccount.homeDir };
    const existing = (status: string) =>
      ({
        id: CAMERA_ID,
        name: "Entrée",
        clientId: CLIENT_ID,
        client: { id: CLIENT_ID, name: "Ancien", status: "ACTIVE" },
        status,
        transferAccount: ACCOUNT,
      }) as unknown as CameraRecord;
    const input = { toClientId: NEW_CLIENT_ID, note: "  Vente du site  ", confirm: true as const };

    beforeEach(() => {
      repository.findClient.mockResolvedValue({
        id: NEW_CLIENT_ID,
        name: "Nouveau",
        status: "ACTIVE",
      });
      transferAccounts.rotateForTransfer.mockResolvedValue({
        credentials: { ...transferAccount, password: "nouveau-secret" },
        status: "ACTIVE",
      });
      repository.transferOwnership.mockImplementation(async (_input, record) => {
        await record("tx", "transfer-1");
        return { camera: RECORD, transfer: { id: "transfer-1" } };
      });
      presenter.presentTransfer.mockReturnValue({ id: "transfer-1" });
    });

    it("renouvelle le mot de passe, remet la caméra en attente et historise le transfert", async () => {
      repository.findDetail.mockResolvedValue(existing("ACTIVE"));
      const before = Date.now();

      const result = await service.transferOwnership(CAMERA_ID, input, ADMIN, META);

      expect(transferAccounts.rotateForTransfer).toHaveBeenCalledWith(ACCOUNT, "PENDING", "ACTIVE");
      const [record] = repository.transferOwnership.mock.calls[0]!;
      expect(record).toMatchObject({
        cameraId: CAMERA_ID,
        fromClientId: CLIENT_ID,
        toClientId: NEW_CLIENT_ID,
        performedById: "admin-1",
        note: "Vente du site",
        previousStatus: "ACTIVE",
        status: "PENDING",
        transferStatus: "ACTIVE",
      });
      // Anciennes images supprimées 30 jours après le transfert (PC-9).
      const deleteAt = (record.oldImagesDeleteAt as Date).getTime();
      expect(deleteAt - before).toBeGreaterThanOrEqual(30 * 86_400_000);
      expect(deleteAt - Date.now()).toBeLessThanOrEqual(30 * 86_400_000);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "camera.ownership_transferred",
          clientId: NEW_CLIENT_ID,
          reason: "Vente du site",
          metadata: expect.objectContaining({ transferId: "transfer-1", fromClientId: CLIENT_ID }),
        }),
        "tx",
      );
      expect(result.transferAccount?.password).toBe("nouveau-secret");
    });

    it("une caméra suspendue reste suspendue", async () => {
      repository.findDetail.mockResolvedValue(existing("SUSPENDED"));
      await service.transferOwnership(CAMERA_ID, input, ADMIN, META);
      expect(transferAccounts.rotateForTransfer).toHaveBeenCalledWith(
        ACCOUNT,
        "SUSPENDED",
        "ACTIVE",
      );
      expect(repository.transferOwnership.mock.calls[0]![0].status).toBe("SUSPENDED");
    });

    it("refuse le même client et un client non actif", async () => {
      repository.findDetail.mockResolvedValue(existing("ACTIVE"));
      await expect(
        service.transferOwnership(CAMERA_ID, { ...input, toClientId: CLIENT_ID }, ADMIN, META),
      ).rejects.toMatchObject({ code: "CAMERA_ALREADY_OWNED" });

      repository.findClient.mockResolvedValue({
        id: NEW_CLIENT_ID,
        name: "Nouveau",
        status: "DEACTIVATED",
      });
      await expect(service.transferOwnership(CAMERA_ID, input, ADMIN, META)).rejects.toMatchObject({
        code: "CLIENT_NOT_ACTIVE",
      });
      expect(transferAccounts.rotateForTransfer).not.toHaveBeenCalled();
      expect(repository.transferOwnership).not.toHaveBeenCalled();
    });

    it("SFTPGo indisponible : rien n'est transféré", async () => {
      repository.findDetail.mockResolvedValue(existing("ACTIVE"));
      transferAccounts.rotateForTransfer.mockRejectedValue(new Error("SFTPGo"));
      await expect(service.transferOwnership(CAMERA_ID, input, ADMIN, META)).rejects.toMatchObject({
        code: "CAMERA_TRANSFER_ACCOUNT_SYNC_FAILED",
      });
      expect(repository.transferOwnership).not.toHaveBeenCalled();
    });

    it("caméra inconnue : 404", async () => {
      repository.findDetail.mockResolvedValue(null);
      await expect(service.transferOwnership(CAMERA_ID, input, ADMIN, META)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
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
});
