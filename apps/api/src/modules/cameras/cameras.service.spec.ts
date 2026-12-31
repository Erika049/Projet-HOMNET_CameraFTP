import { Prisma } from "@prisma/client";
import type { CameraItem } from "@camera-ftp/shared";
import type { AuditService } from "../audit/audit.service";
import type { AuthUser } from "../identity/auth.decorators";
import type { CamerasPresenter } from "./cameras.presenter";
import type { CameraTransferAccountsService } from "./camera-transfer-accounts.service";
import type { CamerasRepository } from "./cameras.repository";
import type { ClientSubscriptionsService } from "../subscriptions/client-subscriptions.service";
import { unprocessable } from "../../common/errors";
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
  const subscriptions = { assertCameraCapacity: jest.fn() };
  const limitReached = () =>
    unprocessable(
      "PLAN_CAMERA_LIMIT_REACHED",
      "Ce client a déjà 2 caméras ; son offre en autorise 2.",
    );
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
  const audit = { record: jest.fn(), recordSafely: jest.fn() };
  const ACTOR = { id: "admin-0", role: "ADMIN", displayName: "Admin HOMNET" } as AuthUser;
  const REQUEST = { ip: "127.0.0.1", userAgent: "jest", requestId: null };
  const create = (input: Parameters<CamerasService["create"]>[0]) =>
    service.create(input, ACTOR, REQUEST);
  const update = (id: string, input: Parameters<CamerasService["update"]>[1]) =>
    service.update(id, input, ACTOR, REQUEST);
  const changeStatus = (id: string, input: Parameters<CamerasService["changeStatus"]>[1]) =>
    service.changeStatus(id, input, ACTOR, REQUEST);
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
      audit as unknown as AuditService,
      subscriptions as unknown as ClientSubscriptionsService,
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

    const result = await create({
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
      create({
        clientId: CLIENT_ID,
        name: "EntrÃ©e",
        serialNumber: "DEMO-CAM-03",
        manufacturer: "HIKVISION",
        location: "Portail",
        resolutionWidth: 2560,
        resolutionHeight: 1440,
      }),
    ).rejects.toMatchObject({ status: 404, code: "CAMERA_CLIENT_NOT_FOUND" });
  });

  it("offre au maximum de caméras : refusée avant la création du compte de transfert (ABO-03)", async () => {
    subscriptions.assertCameraCapacity.mockRejectedValue(limitReached());

    await expect(
      create({
        clientId: CLIENT_ID,
        name: "Quai",
        serialNumber: "DEMO-CAM-09",
        manufacturer: "HIKVISION",
        location: "Quai",
        resolutionWidth: 1920,
        resolutionHeight: 1080,
      }),
    ).rejects.toMatchObject({ code: "PLAN_CAMERA_LIMIT_REACHED" });
    expect(subscriptions.assertCameraCapacity).toHaveBeenCalledWith(CLIENT_ID);
    expect(transferAccounts.provision).not.toHaveBeenCalled();
    expect(repository.create).not.toHaveBeenCalled();
  });

  it("caméra détachée remise en service : limite de l'offre vérifiée ; autre changement : non", async () => {
    repository.findDetail.mockResolvedValue({ ...RECORD, status: "DETACHED" });
    subscriptions.assertCameraCapacity.mockRejectedValue(limitReached());
    await expect(changeStatus(CAMERA_ID, { status: "ACTIVE" })).rejects.toMatchObject({
      code: "PLAN_CAMERA_LIMIT_REACHED",
    });
    expect(transferAccounts.synchronize).not.toHaveBeenCalled();

    subscriptions.assertCameraCapacity.mockReset();
    repository.findDetail.mockResolvedValue({ ...RECORD, status: "ACTIVE" });
    repository.updateStatus.mockResolvedValue(RECORD);
    await changeStatus(CAMERA_ID, { status: "SUSPENDED" });
    expect(subscriptions.assertCameraCapacity).not.toHaveBeenCalled();
    expect(audit.recordSafely).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "camera.status_changed",
        target: expect.objectContaining({ type: "camera", id: CAMERA_ID }),
        metadata: { from: "ACTIVE", to: "SUSPENDED" },
      }),
    );
  });

  it("signale un numÃ©ro de sÃ©rie dÃ©jÃ  utilisÃ©", async () => {
    repository.findClient.mockResolvedValue({
      id: CLIENT_ID,
      name: "Client démo",
      status: "ACTIVE",
    });
    repository.create.mockRejectedValue(duplicateSerial());

    await expect(
      create({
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

    await expect(update(CAMERA_ID, { name: "Nouveau" })).rejects.toMatchObject({
      status: 404,
      code: "CAMERA_NOT_FOUND",
    });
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

      await update(CAMERA_ID, { transferProtocol: "FTPS" });
      expect(transferAccounts.applyProtocol).toHaveBeenCalledWith(CAMERA_ID, account, "FTPS");
      expect(order).toEqual(["sftpgo", "base"]);
    });

    it("SFTPGo indisponible : 503 et protocole inchangé en base", async () => {
      repository.findDetail.mockResolvedValue(existing);
      transferAccounts.applyProtocol.mockRejectedValue(new Error("SFTPGo indisponible"));

      await expect(update(CAMERA_ID, { transferProtocol: "SFTP" })).rejects.toMatchObject({
        response: { code: "CAMERA_TRANSFER_ACCOUNT_SYNC_FAILED" },
      });
      expect(repository.update).not.toHaveBeenCalled();
    });

    it("protocole inchangé ou autre champ : le compte n'est pas touché", async () => {
      repository.findDetail.mockResolvedValue(existing);
      repository.update.mockResolvedValue(RECORD);
      await update(CAMERA_ID, { transferProtocol: "FTP", name: "Grue" });
      await update(CAMERA_ID, { name: "Grue" });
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
      create({
        clientId: CLIENT_ID,
        name: "EntrÃ©e",
        serialNumber: "DEMO-CAM-03",
        manufacturer: "HIKVISION",
        location: "Portail",
        resolutionWidth: 2560,
        resolutionHeight: 1440,
      }),
    ).rejects.toMatchObject({ status: 409, code: "CAMERA_SERIAL_CONFLICT" });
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

    it("nouveau client au maximum de caméras de son offre : rien n'est transféré (ABO-03)", async () => {
      repository.findDetail.mockResolvedValue(existing("ACTIVE"));
      subscriptions.assertCameraCapacity.mockRejectedValue(limitReached());
      await expect(service.transferOwnership(CAMERA_ID, input, ADMIN, META)).rejects.toMatchObject({
        code: "PLAN_CAMERA_LIMIT_REACHED",
      });
      expect(subscriptions.assertCameraCapacity).toHaveBeenCalledWith(NEW_CLIENT_ID);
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
      await expect(service.transferOwnership(CAMERA_ID, input, ADMIN, META)).rejects.toMatchObject({
        status: 404,
        code: "CAMERA_NOT_FOUND",
      });
    });
  });
});
