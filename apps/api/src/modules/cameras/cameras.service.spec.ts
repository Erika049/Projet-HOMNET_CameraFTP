import { ConflictException, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { CameraItem } from "@camera-ftp/shared";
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
    applyProtocol: jest.fn(),
  };
  const transferAccount = {
    username: "cam-0123456789abcdef01234567",
    password: "secret",
    homeDir: `/srv/sftpgo/data/cameras/${CAMERA_ID}`,
  };
  let service: CamerasService;

  beforeEach(() => {
    jest.resetAllMocks();
    service = new CamerasService(
      repository as unknown as CamerasRepository,
      presenter as unknown as CamerasPresenter,
      transferAccounts as unknown as CameraTransferAccountsService,
    );
    presenter.present.mockReturnValue(ITEM);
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
});
