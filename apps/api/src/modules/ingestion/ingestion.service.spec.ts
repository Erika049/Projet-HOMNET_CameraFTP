import type { SftpgoUploadEvent } from "@camera-ftp/shared";
import type { RedisService } from "../../common/redis/redis.service";
import type { PrismaService } from "../../database/prisma.service";
import type { CamerasRepository } from "../cameras/cameras.repository";
import { IngestionService } from "./ingestion.service";

const CAMERA_ID = "da5a88a1-397d-4a10-bb8e-7b5cecf9ef1a";
const HOME = "/srv/sftpgo/data/cameras";

function event(over: Partial<SftpgoUploadEvent> = {}): SftpgoUploadEvent {
  return {
    uid: "CwWSpkbihQ5CCBQmDE74Ta",
    event: "upload",
    status: 1,
    username: "cam7i5e2xrmz",
    virtualPath: "/192.168.1.177_01_20261215233450409_TIMING.jpg",
    fsPath: `${HOME}/${CAMERA_ID}/192.168.1.177_01_20261215233450409_TIMING.jpg`,
    fileSize: 31734,
    protocol: "FTP",
    timestamp: "1797375563773614633",
    error: "",
    ...over,
  };
}

function setup(opts: { camera?: unknown; seen?: boolean; enqueueFails?: boolean } = {}) {
  const redis = {
    client: {
      set: jest.fn().mockResolvedValue(opts.seen ? null : "OK"),
      del: jest.fn(),
    },
  };
  const prisma = { receptionLog: { create: jest.fn() } };
  const cameras = {
    findByTransferUsername: jest
      .fn()
      .mockResolvedValue(
        opts.camera === undefined
          ? { cameraId: CAMERA_ID, cameraStatus: "PENDING", protocol: "FTP" }
          : opts.camera,
      ),
  };
  const queue = {
    enqueue: opts.enqueueFails
      ? jest.fn().mockRejectedValue(new Error("Redis indisponible"))
      : jest.fn(),
  };
  const service = new IngestionService(
    prisma as unknown as PrismaService,
    redis as unknown as RedisService,
    cameras as unknown as CamerasRepository,
    { cameraHomePrefix: HOME } as never,
    queue,
  );
  return { service, redis, prisma, queue };
}

describe("IngestionService.handleUploadEvent", () => {
  it("met en file un dépôt réussi, identifié par l'événement SFTPGo", async () => {
    const { service, queue, prisma, redis } = setup();
    await expect(service.handleUploadEvent(event())).resolves.toBe("queued");

    expect(redis.client.set).toHaveBeenCalledWith(
      "ingestion:event:CwWSpkbihQ5CCBQmDE74Ta",
      "1",
      "EX",
      604800,
      "NX",
    );
    expect(queue.enqueue).toHaveBeenCalledWith({
      eventId: "CwWSpkbihQ5CCBQmDE74Ta",
      cameraId: CAMERA_ID,
      transferUsername: "cam7i5e2xrmz",
      virtualPath: "/192.168.1.177_01_20261215233450409_TIMING.jpg",
      storagePath: `${HOME}/${CAMERA_ID}/192.168.1.177_01_20261215233450409_TIMING.jpg`,
      sizeBytes: 31734,
      protocol: "FTP",
      // Horodatage SFTPGo en nanosecondes → date de réception à la milliseconde.
      receivedAt: new Date(1797375563773).toISOString(),
    });
    expect(prisma.receptionLog.create).not.toHaveBeenCalled();
  });

  it("ignore un événement déjà reçu (même identifiant)", async () => {
    const { service, queue, prisma } = setup({ seen: true });
    await expect(service.handleUploadEvent(event())).resolves.toBe("duplicate");
    expect(queue.enqueue).not.toHaveBeenCalled();
    expect(prisma.receptionLog.create).not.toHaveBeenCalled();
  });

  it.each([
    ["compte inconnu", { username: "cam-inconnu" }, null, "REJECTED_SENDER", null],
    [
      "taille dépassée (statut 3)",
      { status: 3, fileSize: 0 },
      undefined,
      "REJECTED_SIZE",
      CAMERA_ID,
    ],
    [
      "dépôt en erreur (statut 2)",
      { status: 2, error: "connexion perdue" },
      undefined,
      "INCOMPLETE",
      CAMERA_ID,
    ],
    [
      "fichier hors du dossier de la caméra",
      { fsPath: `${HOME}/${CAMERA_ID}/../autre/img.jpg` },
      undefined,
      "REJECTED_INVALID",
      CAMERA_ID,
    ],
  ])("trace un refus : %s", async (_label, over, camera, outcome, cameraId) => {
    const { service, queue, prisma } = setup({ camera });
    await expect(
      service.handleUploadEvent(event(over as Partial<SftpgoUploadEvent>)),
    ).resolves.toBe("rejected");
    expect(queue.enqueue).not.toHaveBeenCalled();
    expect(prisma.receptionLog.create.mock.calls[0][0].data).toMatchObject({
      outcome,
      cameraId,
      transferUsername: (over as { username?: string }).username ?? "cam7i5e2xrmz",
      protocol: "FTP",
    });
  });

  it("libère l'événement si la mise en file échoue, pour pouvoir le rejouer", async () => {
    const { service, redis } = setup({ enqueueFails: true });
    await expect(service.handleUploadEvent(event())).rejects.toThrow("Redis indisponible");
    expect(redis.client.del).toHaveBeenCalledWith("ingestion:event:CwWSpkbihQ5CCBQmDE74Ta");
  });
});
