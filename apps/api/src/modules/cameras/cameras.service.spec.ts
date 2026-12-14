import { ConflictException, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { CameraItem } from "@camera-ftp/shared";
import type { CamerasPresenter } from "./cameras.presenter";
import type { CamerasRepository } from "./cameras.repository";
import { CamerasService } from "./cameras.service";
import type { CameraRecord, PortalCameraRecord } from "./cameras.types";

const CAMERA_ID = "6f1c2a10-0f4a-4d1e-8b37-1a2b3c4d5e02";
const CLIENT_ID = "b4f2c1d8-2f1a-4f6c-9d3e-7a1b2c3d4e5f";
const RECORD = { id: CAMERA_ID, clientId: CLIENT_ID } as unknown as CameraRecord;
const ITEM: CameraItem = {
  id: CAMERA_ID,
  clientId: CLIENT_ID,
  clientName: "Client démo",
  name: "Entrée",
  serialNumber: "DEMO-CAM-03",
  manufacturer: "Hikvision",
  model: null,
  location: "Portail",
  resolution: "4 MP",
  transferProtocol: "ftp",
  status: "en_attente",
  captureIntervalSeconds: 3,
  lastReceivedAt: null,
  imagesCount: 0,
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
    clientExists: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateStatus: jest.fn(),
  };
  const presenter = {
    present: jest.fn(),
    presentPortal: jest.fn(),
  };
  let service: CamerasService;

  beforeEach(() => {
    jest.resetAllMocks();
    service = new CamerasService(
      repository as unknown as CamerasRepository,
      presenter as unknown as CamerasPresenter,
    );
    presenter.present.mockReturnValue(ITEM);
  });

  it("crée une caméra en normalisant le numéro de série et les valeurs par défaut", async () => {
    repository.clientExists.mockResolvedValue(true);
    repository.create.mockResolvedValue(RECORD);

    const result = await service.create({
      clientId: CLIENT_ID,
      name: "Entrée",
      serialNumber: " demo-cam-03 ",
      manufacturer: "Hikvision",
      location: "Portail",
      resolution: "4 MP",
    });

    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        serialNumber: "DEMO-CAM-03",
        transferProtocol: "ftp",
        captureIntervalSeconds: 3,
      }),
    );
    expect(result).toBe(ITEM);
  });

  it("refuse une caméra si le client est inconnu", async () => {
    repository.clientExists.mockResolvedValue(false);

    await expect(
      service.create({
        clientId: CLIENT_ID,
        name: "Entrée",
        serialNumber: "DEMO-CAM-03",
        manufacturer: "Hikvision",
        location: "Portail",
        resolution: "4 MP",
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("signale un numéro de série déjà utilisé", async () => {
    repository.clientExists.mockResolvedValue(true);
    repository.create.mockRejectedValue(duplicateSerial());

    await expect(
      service.create({
        clientId: CLIENT_ID,
        name: "Entrée",
        serialNumber: "DEMO-CAM-03",
        manufacturer: "Hikvision",
        location: "Portail",
        resolution: "4 MP",
      }),
    ).rejects.toMatchObject({ response: { code: "CAMERA_SERIAL_CONFLICT" } });
  });

  it("refuse la modification d'une caméra absente", async () => {
    repository.findDetail.mockResolvedValue(null);

    await expect(service.update(CAMERA_ID, { name: "Nouveau" })).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it("liste uniquement les caméras du client pour le portail", async () => {
    const records = [{} as PortalCameraRecord];
    repository.findPortalCameras.mockResolvedValue(records);
    presenter.presentPortal.mockReturnValue({
      id: CAMERA_ID,
      name: "Entrée",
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
    repository.clientExists.mockResolvedValue(true);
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
        name: "Entrée",
        serialNumber: "DEMO-CAM-03",
        manufacturer: "Hikvision",
        location: "Portail",
        resolution: "4 MP",
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
