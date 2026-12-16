import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { beforeEach, describe, it } from "node:test";
import type { IngestionJobData } from "@camera-ftp/shared";
import sharp from "sharp";
import {
  type IngestionContext,
  IngestionProcessor,
  type IngestionRepository,
  type IngestionStorage,
  InvalidIngestionJobError,
  type ReceptionLogEntry,
} from "./ingestion.processor";

const CAMERA_ID = "da5a88a1-397d-4a10-bb8e-7b5cecf9ef1a";
const FILENAME = "192.168.1.177_01_20261216101500123_TIMING.jpg";
const KEY = `incoming/${CAMERA_ID}/${FILENAME}`;

function job(over: Partial<IngestionJobData> = {}): IngestionJobData {
  return {
    eventId: "CwWSpkbihQ5CCBQmDE74Ta",
    cameraId: CAMERA_ID,
    transferUsername: "cam7i5e2xrmz",
    virtualPath: `/${FILENAME}`,
    objectKey: KEY,
    sizeBytes: 0,
    protocol: "FTP",
    receivedAt: "2026-12-16T09:15:01.000Z",
    ...over,
  };
}

const OPEN: IngestionContext = {
  cameraStatus: "PENDING",
  cameraProtocol: "FTP",
  clientStatus: "ACTIVE",
  subscriptionOpen: true,
};

class MemoryStorage implements IngestionStorage {
  objects = new Map<string, Buffer>();
  async size(key: string) {
    return this.objects.get(key)?.length ?? null;
  }
  async read(key: string) {
    const value = this.objects.get(key);
    if (!value) throw new Error("absent");
    return value;
  }
  async copy(source: string, target: string) {
    this.objects.set(target, await this.read(source));
  }
  async remove(key: string) {
    this.objects.delete(key);
  }
}

class MemoryRepository implements IngestionRepository {
  context: IngestionContext | null = OPEN;
  settings: Record<string, unknown> = {
    "reception.max_file_size_mb": 5,
    "reception.allowed_formats": ["jpeg", "png"],
  };
  duplicates = new Map<string, Date>();
  logs: ReceptionLogEntry[] = [];
  async loadContext() {
    return this.context;
  }
  async readSettings() {
    return this.settings;
  }
  async findDuplicate(_cameraId: string, sha256: string) {
    const receivedAt = this.duplicates.get(sha256);
    return receivedAt ? { receivedAt } : null;
  }
  async logRejection(entry: ReceptionLogEntry) {
    this.logs.push(entry);
  }
}

const jpeg = () =>
  sharp({ create: { width: 64, height: 48, channels: 3, background: "#64748B" } })
    .jpeg()
    .toBuffer();

describe("IngestionProcessor", () => {
  let storage: MemoryStorage;
  let repository: MemoryRepository;
  let processor: IngestionProcessor;

  beforeEach(() => {
    storage = new MemoryStorage();
    repository = new MemoryRepository();
    processor = new IngestionProcessor(repository, storage);
  });

  it("accepte une image valide et la laisse dans incoming/ pour le classement", async () => {
    const data = await jpeg();
    storage.objects.set(KEY, data);

    const result = await processor.process(job());

    assert.deepEqual(result, {
      outcome: "ACCEPTED",
      upload: {
        objectKey: KEY,
        format: "JPEG",
        width: 64,
        height: 48,
        sizeBytes: data.length,
        sha256: createHash("sha256").update(data).digest("hex"),
        // Nom Hikvision 10:15:00.123 à Douala → 09:15:00.123 UTC.
        capturedAt: "2026-12-16T09:15:00.123Z",
      },
    });
    assert.ok(storage.objects.has(KEY));
    assert.equal(repository.logs.length, 0);
  });

  const cases: [string, (r: MemoryRepository) => void, string][] = [
    [
      "caméra suspendue",
      (r) => (r.context = { ...OPEN, cameraStatus: "SUSPENDED" }),
      "REJECTED_SENDER",
    ],
    ["caméra inconnue", (r) => (r.context = null), "REJECTED_SENDER"],
    [
      "client désactivé",
      (r) => (r.context = { ...OPEN, clientStatus: "DEACTIVATED" }),
      "REJECTED_SENDER",
    ],
    [
      "abonnement échu",
      (r) => (r.context = { ...OPEN, subscriptionOpen: false }),
      "REJECTED_PLAN_LIMIT",
    ],
    [
      "taille réglée plus petite que le fichier",
      (r) => (r.settings["reception.max_file_size_mb"] = 1),
      "REJECTED_SIZE",
    ],
  ];
  for (const [label, arrange, outcome] of cases) {
    it(`isole en quarantaine et trace : ${label}`, async () => {
      storage.objects.set(KEY, Buffer.concat([await jpeg(), Buffer.alloc(1024 * 1024 + 10)]));
      arrange(repository);

      const result = await processor.process(job());

      const quarantineKey = `quarantine/${CAMERA_ID}/2026/12/16/CwWSpkbihQ5CCBQmDE74Ta_${FILENAME}`;
      assert.deepEqual(result, { outcome, quarantineKey });
      assert.ok(!storage.objects.has(KEY), "le dossier de dépôt est libéré");
      assert.ok(storage.objects.has(quarantineKey), "le fichier est conservé en quarantaine");
      assert.equal(repository.logs[0]?.outcome, outcome);
      assert.equal(repository.logs[0]?.quarantineKey, quarantineKey);
      assert.equal(repository.logs[0]?.transferUsername, "cam7i5e2xrmz");
    });
  }

  it("refuse un fichier qui n'est pas une image (malgré l'extension .jpg)", async () => {
    storage.objects.set(KEY, Buffer.from("MZ exécutable déguisé"));
    const result = await processor.process(job());
    assert.equal(result.outcome, "REJECTED_FORMAT");
  });

  it("refuse une image tronquée, et un format reconnu mais non autorisé", async () => {
    const data = await sharp({
      create: { width: 640, height: 480, channels: 3, background: "#000" },
    })
      .jpeg()
      .toBuffer();
    storage.objects.set(KEY, data.subarray(0, data.length / 2));
    assert.equal((await processor.process(job())).outcome, "REJECTED_INVALID");

    const webpKey = `incoming/${CAMERA_ID}/img.webp`;
    storage.objects.set(
      webpKey,
      await sharp({ create: { width: 8, height: 8, channels: 3, background: "#fff" } })
        .webp()
        .toBuffer(),
    );
    const result = await processor.process(
      job({ objectKey: webpKey, virtualPath: "/img.webp", eventId: "evt-webp-0001" }),
    );
    assert.equal(result.outcome, "REJECTED_FORMAT");
    assert.match(repository.logs[1]?.reason ?? "", /WEBP non autorisé/);
  });

  it("supprime un doublon sans le mettre en quarantaine et le signale", async () => {
    const data = await jpeg();
    storage.objects.set(KEY, data);
    repository.duplicates.set(
      createHash("sha256").update(data).digest("hex"),
      new Date("2026-12-16T08:00:00.000Z"),
    );

    assert.deepEqual(await processor.process(job()), { outcome: "DUPLICATE", quarantineKey: null });
    assert.equal(storage.objects.size, 0);
    assert.match(repository.logs[0]?.reason ?? "", /2026-12-16T08:00:00.000Z/);
  });

  it("ne fait rien si le fichier a déjà été traité (tâche rejouée)", async () => {
    assert.deepEqual(await processor.process(job()), { outcome: "MISSING" });
    assert.equal(repository.logs.length, 0);
  });

  it("refuse définitivement un fichier hors du dossier de la caméra", async () => {
    await assert.rejects(
      processor.process(job({ objectKey: `incoming/${CAMERA_ID}/../autre/x.jpg` })),
      InvalidIngestionJobError,
    );
    await assert.rejects(
      processor.process(job({ objectKey: "incoming/une-autre-camera/x.jpg" })),
      InvalidIngestionJobError,
    );
  });

  it("garde le protocole FTPS configuré de la caméra au journal", async () => {
    storage.objects.set(KEY, Buffer.from("pas une image"));
    repository.context = { ...OPEN, cameraProtocol: "FTPS" };
    await processor.process(job());
    assert.equal(repository.logs[0]?.protocol, "FTPS");
  });
});
