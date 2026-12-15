import type { IngestionJobData } from "@camera-ftp/shared";
import {
  INGESTION_JOB_QUEUE,
  type IngestionJobQueue,
} from "../src/modules/ingestion/ingestion.queue";
import { createTestApp, type TestContext, uid, uniquePhone } from "./support/app";

/** Signalement des dépôts par SFTPGo (CAM-03) : route interne authentifiée par secret partagé. */
describe("Ingestion : événements SFTPGo (e2e)", () => {
  let ctx: TestContext;
  let cameraId: string;
  let username: string;
  let queued: IngestionJobData[];
  const ROUTE = "/api/v1/internal/ingestion/sftpgo-events";
  const auth = () =>
    `Basic ${Buffer.from(`sftpgo:${process.env.SFTPGO_WEBHOOK_SECRET}`).toString("base64")}`;

  beforeAll(async () => {
    ctx = await createTestApp();
    const queue = ctx.app.get<IngestionJobQueue>(INGESTION_JOB_QUEUE);
    jest.spyOn(queue, "enqueue").mockImplementation(async (data) => {
      queued.push(data);
    });
    const login = `ingest-${uid()}`;
    const client = await ctx.prisma.client.create({
      data: {
        code: `CLI-${uid().toUpperCase()}`,
        login,
        name: "Réception E2E",
        email: `${login}@example.cm`,
        phone: uniquePhone(),
        status: "ACTIVE",
        storagePrefix: `clients/${login}/`,
      },
    });
    username = `cam${uid()}x`;
    const camera = await ctx.prisma.camera.create({
      data: {
        clientId: client.id,
        name: "Caméra réception",
        serialNumber: `SN-${uid()}`,
        manufacturer: "HIKVISION",
        protocol: "FTP",
        transferAccount: {
          create: { username, homeDir: `/srv/sftpgo/data/cameras/pending`, status: "ACTIVE" },
        },
      },
    });
    cameraId = camera.id;
  });

  beforeEach(() => {
    queued = [];
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await ctx.close();
  });

  function query(over: Record<string, string> = {}) {
    return {
      uid: `evt${uid()}${uid()}`,
      event: "upload",
      status: "1",
      username,
      virtualPath: "/192.168.1.177_01_20261216101500123_TIMING.jpg",
      fsPath: `/srv/sftpgo/data/cameras/${cameraId}/192.168.1.177_01_20261216101500123_TIMING.jpg`,
      fileSize: "31734",
      protocol: "FTP",
      timestamp: "1797375563773614633",
      error: "",
      ...over,
    };
  }

  it("refuse (401) un appel sans le secret partagé ou avec un mauvais secret", async () => {
    const q = query();
    await ctx.http().post(ROUTE).query(q).expect(401);
    await ctx
      .http()
      .post(ROUTE)
      .set("Authorization", `Basic ${Buffer.from("sftpgo:mauvais-secret").toString("base64")}`)
      .query(q)
      .expect(401);
    expect(queued).toHaveLength(0);
  });

  it("refuse (400) un événement mal formé", async () => {
    const res = await ctx
      .http()
      .post(ROUTE)
      .set("Authorization", auth())
      .query(query({ status: "9", timestamp: "hier" }))
      .expect(400);
    expect(res.body.code).toBe("VALIDATION_ERROR");
    expect(queued).toHaveLength(0);
  });

  it("met en file un dépôt réussi, une seule fois même si SFTPGo le signale deux fois", async () => {
    const q = query();
    const first = await ctx.http().post(ROUTE).set("Authorization", auth()).query(q).expect(202);
    expect(first.body).toEqual({ result: "queued" });
    expect(queued).toEqual([
      expect.objectContaining({
        eventId: q.uid,
        cameraId,
        transferUsername: username,
        virtualPath: q.virtualPath,
        sizeBytes: 31734,
        protocol: "FTP",
      }),
    ]);

    const again = await ctx.http().post(ROUTE).set("Authorization", auth()).query(q).expect(202);
    expect(again.body).toEqual({ result: "duplicate" });
    expect(queued).toHaveLength(1);
  });

  it("trace au journal de réception un dépôt refusé pour la taille et un émetteur inconnu", async () => {
    await ctx
      .http()
      .post(ROUTE)
      .set("Authorization", auth())
      .query(query({ status: "3", fileSize: "0", virtualPath: "/trop-gros.jpg" }))
      .expect(202, { result: "rejected" });
    await ctx
      .http()
      .post(ROUTE)
      .set("Authorization", auth())
      .query(query({ username: "cam-inconnu-999", virtualPath: "/intrus.jpg" }))
      .expect(202, { result: "rejected" });

    const logs = await ctx.prisma.receptionLog.findMany({
      where: { filename: { in: ["trop-gros.jpg", "intrus.jpg"] } },
      orderBy: { id: "asc" },
    });
    expect(logs).toEqual([
      expect.objectContaining({ outcome: "REJECTED_SIZE", cameraId, protocol: "FTP" }),
      expect.objectContaining({
        outcome: "REJECTED_SENDER",
        cameraId: null,
        transferUsername: "cam-inconnu-999",
      }),
    ]);
    expect(queued).toHaveLength(0);
  });
});
