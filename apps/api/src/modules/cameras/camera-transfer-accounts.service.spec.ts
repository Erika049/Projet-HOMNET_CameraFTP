import type { CameraRecord } from "./cameras.types";
import {
  CameraTransferAccountsService,
  createTransferPassword,
  createTransferUsername,
  isTransferAccountEnabled,
} from "./camera-transfer-accounts.service";
import type { PlatformSettingsService } from "../../common/settings/platform-settings.service";
import type { ClientLifecycleHooks } from "../clients/client-lifecycle.hooks";
import type { CamerasRepository } from "./cameras.repository";
import type { SftpgoConfig } from "./sftpgo.config";
import type { SftpgoGateway } from "./sftpgo.gateway";

const CAMERA_ID = "6f1c2a10-0f4a-4d1e-8b37-1a2b3c4d5e02";
const ACCOUNT = {
  username: "cam-0123456789abcdef01234567",
  homeDir: `/srv/sftpgo/data/cameras/${CAMERA_ID}`,
  status: "ACTIVE" as const,
  passwordSetAt: new Date("2026-12-14T08:00:00.000Z"),
  lastLoginAt: null,
  createdAt: new Date("2026-12-14T08:00:00.000Z"),
  updatedAt: new Date("2026-12-14T08:00:00.000Z"),
};
const CONFIG: SftpgoConfig = {
  baseUrl: "http://localhost:8080",
  adminUser: "admin",
  adminPassword: "admin",
  timeoutMs: 5_000,
  cameraHomePrefix: "/srv/sftpgo/data/cameras",
  storage: {
    bucket: "cameraftp",
    region: "us-east-1",
    endpoint: "http://minio:9000",
    accessKey: "cameraftp",
    secretKey: "cameraftp-secret",
  },
};
const RECORD = {
  id: CAMERA_ID,
  client: {
    id: "b4f2c1d8-2f1a-4f6c-9d3e-7a1b2c3d4e5f",
    name: "Client démo",
    status: "ACTIVE",
  },
  transferAccount: ACCOUNT,
} as unknown as CameraRecord;

describe("CameraTransferAccountsService", () => {
  const gateway = {
    createCameraUser: jest.fn(),
    setUserEnabled: jest.fn(),
    resetPassword: jest.fn(),
    deleteUser: jest.fn(),
    alignCameraUser: jest.fn(),
  };
  const repository = {
    markPasswordReset: jest.fn(),
    findTransferAccountsByClient: jest.fn(),
    updateTransferAccountStatus: jest.fn(),
    listTransferAccounts: jest.fn(),
  };
  const hooks = { register: jest.fn() };
  // Paramètres en base : taille maximale de réception (Mo).
  const settings = { get: jest.fn() };
  let service: CameraTransferAccountsService;

  beforeEach(() => {
    jest.resetAllMocks();
    service = new CameraTransferAccountsService(
      CONFIG,
      gateway as unknown as SftpgoGateway,
      repository as unknown as CamerasRepository,
      hooks as unknown as ClientLifecycleHooks,
      settings as unknown as PlatformSettingsService,
    );
    settings.get.mockImplementation((key: string, fallback: unknown) =>
      Promise.resolve(key === "reception.max_file_size_mb" ? 8 : fallback),
    );
    service.onModuleInit();
  });

  it("génère des identifiants opaques sans numéro de série", () => {
    const first = createTransferUsername();
    const second = createTransferUsername();
    const password = createTransferPassword();

    // Courts et sans caractère ambigu : saisis à la main dans les champs FTP des caméras.
    expect(first).toMatch(/^cam[a-km-np-z2-9]{9}$/);
    expect(first).not.toBe(second);
    expect(password).toMatch(/^[A-HJ-NP-Za-km-np-z2-9]{16}$/);
    expect(password).not.toBe(createTransferPassword());
    const many = Array.from({ length: 200 }, createTransferPassword).join("");
    expect(many).not.toMatch(/[0O1lI_-]/);
  });

  it("provisionne un compte actif pour une caméra d'un client actif", async () => {
    const result = await service.provision(CAMERA_ID, "PENDING", "ACTIVE", "FTPS");

    expect(result.credentials.homeDir).toBe(`/srv/sftpgo/data/cameras/${CAMERA_ID}`);
    expect(result.record).toEqual({
      username: result.credentials.username,
      homeDir: result.credentials.homeDir,
      status: "ACTIVE",
    });
    expect(gateway.createCameraUser).toHaveBeenCalledWith({
      ...result.credentials,
      cameraId: CAMERA_ID,
      enabled: true,
      maxUploadFileSize: 8 * 1024 * 1024,
      protocol: "FTPS",
    });
  });

  it("taille invalide en base : le compte reçoit la limite par défaut de 5 Mo", async () => {
    settings.get.mockImplementation((key: string, fallback: unknown) =>
      Promise.resolve(key === "reception.max_file_size_mb" ? "beaucoup" : fallback),
    );
    await service.provision(CAMERA_ID, "PENDING", "ACTIVE", "FTPS");
    expect(gateway.createCameraUser).toHaveBeenCalledWith(
      expect.objectContaining({ maxUploadFileSize: 5 * 1024 * 1024 }),
    );
  });

  it("aligne tous les comptes (taille, protocole, stockage) et compte les échecs", async () => {
    repository.listTransferAccounts.mockResolvedValue([
      { username: "cam-a", cameraId: "id-a", protocol: "FTP" },
      { username: "cam-b", cameraId: "id-b", protocol: "SFTP" },
      { username: "cam-c", cameraId: "id-c", protocol: "FTPS" },
    ]);
    gateway.alignCameraUser
      .mockResolvedValueOnce(true)
      .mockRejectedValueOnce(new Error("SFTPGo indisponible"))
      .mockResolvedValueOnce(false);

    await expect(service.alignAccounts()).resolves.toEqual({ updated: 1, failed: 1 });
    expect(gateway.alignCameraUser).toHaveBeenCalledWith({
      username: "cam-a",
      cameraId: "id-a",
      maxUploadFileSize: 8 * 1024 * 1024,
      protocol: "FTP",
    });
    expect(gateway.alignCameraUser).toHaveBeenCalledTimes(3);
  });

  it("provisionne un compte suspendu si le client est suspendu", async () => {
    const result = await service.provision(CAMERA_ID, "PENDING", "DEACTIVATED", "SFTP");

    expect(result.record.status).toBe("BLOCKED");
    expect(gateway.createCameraUser).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: false }),
    );
  });

  it("désactive le compte quand la caméra est désactivée", async () => {
    const status = await service.synchronize(RECORD, "SUSPENDED");

    expect(status).toBe("BLOCKED");
    expect(gateway.setUserEnabled).toHaveBeenCalledWith(ACCOUNT.username, false);
  });

  it("réactive le compte quand le client et la caméra sont actifs", async () => {
    const status = await service.synchronize(RECORD, "ACTIVE");

    expect(status).toBe("ACTIVE");
    expect(gateway.setUserEnabled).toHaveBeenCalledWith(ACCOUNT.username, true);
  });

  it("ignore une caméra sans compte de transfert", async () => {
    const status = await service.synchronize({ ...RECORD, transferAccount: null }, "SUSPENDED");

    expect(status).toBeUndefined();
    expect(gateway.setUserEnabled).not.toHaveBeenCalled();
  });

  it("synchronise tous les comptes d'un client selon chaque caméra", async () => {
    repository.findTransferAccountsByClient.mockResolvedValue([
      { cameraId: "camera-active", username: "cam-active", cameraStatus: "ACTIVE" },
      { cameraId: "camera-disabled", username: "cam-disabled", cameraStatus: "SUSPENDED" },
    ]);

    await service.synchronizeClient("b4f2c1d8-2f1a-4f6c-9d3e-7a1b2c3d4e5f", "ACTIVE");

    expect(gateway.setUserEnabled).toHaveBeenNthCalledWith(1, "cam-active", true);
    expect(gateway.setUserEnabled).toHaveBeenNthCalledWith(2, "cam-disabled", false);
    expect(repository.updateTransferAccountStatus).toHaveBeenNthCalledWith(
      1,
      "camera-active",
      "ACTIVE",
    );
    expect(repository.updateTransferAccountStatus).toHaveBeenNthCalledWith(
      2,
      "camera-disabled",
      "BLOCKED",
    );
  });

  it("réinitialise le mot de passe et met à jour la date locale", async () => {
    const result = await service.reset(CAMERA_ID, ACCOUNT);

    expect(gateway.resetPassword).toHaveBeenCalledWith(ACCOUNT.username, result.password);
    expect(repository.markPasswordReset).toHaveBeenCalledWith(CAMERA_ID);
    expect(result.username).toBe(ACCOUNT.username);
    expect(result.homeDir).toBe(ACCOUNT.homeDir);
    expect(result.password).not.toBe("Demo123!");
  });

  it("calcule l'activation à partir du client et de la caméra", () => {
    expect(isTransferAccountEnabled("PENDING", "ACTIVE")).toBe(true);
    expect(isTransferAccountEnabled("ACTIVE", "ACTIVE")).toBe(true);
    expect(isTransferAccountEnabled("OFFLINE", "ACTIVE")).toBe(true);
    expect(isTransferAccountEnabled("SUSPENDED", "ACTIVE")).toBe(false);
    expect(isTransferAccountEnabled("DETACHED", "ACTIVE")).toBe(false);
    expect(isTransferAccountEnabled("ACTIVE", null)).toBe(false);
    expect(isTransferAccountEnabled("ACTIVE", "DEACTIVATED")).toBe(false);
  });
});
