import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CameraAlert, IngestionJobData } from "@camera-ftp/shared";
import {
  type FailedIngestionJob,
  type IncomingObject,
  type SweepQueue,
  sweepIncoming,
} from "./ingestion-sweep";

const CAMERA_ID = "da5a88a1-397d-4a10-bb8e-7b5cecf9ef1a";
const NOW = new Date("2026-12-16T10:00:00.000Z");
const OLD = new Date("2026-12-16T09:50:00.000Z");
const OPTIONS = { now: NOW, minAgeMs: 120_000, backlogAlertMs: 45 * 60_000 };

function lister(objects: IncomingObject[]) {
  return {
    async *listIncoming() {
      yield* objects;
    },
  };
}

const repository = {
  async transferAccountOf(cameraId: string) {
    return cameraId === CAMERA_ID ? { username: "cam7i5e2xrmz", protocol: "FTPS" } : null;
  },
};

class MemoryQueue implements SweepQueue {
  added: { data: IngestionJobData; jobId: string; attempts: number }[] = [];
  pending = new Set<string>();
  failed = new Map<string, FailedIngestionJob>();
  stateReads = 0;
  async add(_name: string, data: IngestionJobData, options: { jobId: string; attempts: number }) {
    this.added.push({ data, jobId: options.jobId, attempts: options.attempts });
  }
  async pendingObjectKeys() {
    this.stateReads += 1;
    return this.pending;
  }
  async failedJobsByObjectKey() {
    this.stateReads += 1;
    return this.failed;
  }
}

class MemoryAlerts {
  sent: CameraAlert[] = [];
  async send(alert: CameraAlert) {
    this.sent.push(alert);
  }
}

const key = (name: string) => `incoming/${CAMERA_ID}/${name}`;

describe("sweepIncoming", () => {
  it("met en file les dépôts non signalés, une seule fois, et ignore dossiers, dépôts récents et caméras inconnues", async () => {
    const queue = new MemoryQueue();
    const alerts = new MemoryAlerts();
    const objects = [
      { key: key("img.jpg"), size: 100, lastModified: OLD },
      { key: key("sous/dossier/"), size: 0, lastModified: OLD },
      { key: key("recent.jpg"), size: 100, lastModified: new Date("2026-12-16T09:59:30Z") },
      { key: "incoming/pas-un-uuid/x.jpg", size: 1, lastModified: OLD },
      {
        key: "incoming/00000000-0000-4000-8000-000000000000/orphelin.jpg",
        size: 1,
        lastModified: OLD,
      },
    ];

    const result = await sweepIncoming(lister(objects), repository, queue, alerts, OPTIONS);

    assert.deepEqual(result, { queued: 1, relaunched: 0, backlog: null });
    assert.equal(queue.added[0]?.attempts, 8);
    assert.deepEqual(queue.added[0]?.data, {
      eventId: queue.added[0]?.jobId,
      cameraId: CAMERA_ID,
      transferUsername: "cam7i5e2xrmz",
      virtualPath: "/img.jpg",
      objectKey: key("img.jpg"),
      sizeBytes: 100,
      protocol: "FTP",
      receivedAt: OLD.toISOString(),
    });
    assert.match(queue.added[0]?.jobId ?? "", /^sweep-[0-9a-f]{16}-\d+$/);
    assert.equal(alerts.sent.length, 0);

    // Même objet au passage suivant : même identifiant de tâche (BullMQ ne le rajoute pas).
    await sweepIncoming(lister(objects), repository, queue, alerts, OPTIONS);
    assert.equal(queue.added[1]?.jobId, queue.added[0]?.jobId);
  });

  it("laisse à sa tâche un fichier déjà en file (reprise en attente après une panne)", async () => {
    const queue = new MemoryQueue();
    queue.pending.add(key("img.jpg"));

    const result = await sweepIncoming(
      lister([{ key: key("img.jpg"), size: 100, lastModified: OLD }]),
      repository,
      queue,
      new MemoryAlerts(),
      OPTIONS,
    );

    assert.deepEqual(result, { queued: 0, relaunched: 0, backlog: null });
    assert.equal(queue.added.length, 0);
  });

  it("relance la tâche d'un fichier dont toutes les tentatives ont échoué (panne prolongée)", async () => {
    const queue = new MemoryQueue();
    let retries = 0;
    queue.failed.set(key("img.jpg"), {
      async retry() {
        retries += 1;
      },
    });

    const result = await sweepIncoming(
      lister([{ key: key("img.jpg"), size: 100, lastModified: OLD }]),
      repository,
      queue,
      new MemoryAlerts(),
      OPTIONS,
    );

    assert.deepEqual(result, { queued: 0, relaunched: 1, backlog: null });
    assert.equal(retries, 1);
    assert.equal(queue.added.length, 0, "pas de seconde tâche pour le même fichier");
  });

  it("prévient HOMNET quand des fichiers restent bloqués au-delà du délai d'alerte", async () => {
    const queue = new MemoryQueue();
    const alerts = new MemoryAlerts();
    const oldest = new Date("2026-12-16T08:00:00.000Z");
    queue.pending.add(key("a.jpg"));

    const result = await sweepIncoming(
      lister([
        { key: key("a.jpg"), size: 1, lastModified: new Date("2026-12-16T09:00:00.000Z") },
        { key: key("b.jpg"), size: 1, lastModified: oldest },
        { key: key("c.jpg"), size: 1, lastModified: OLD },
      ]),
      repository,
      queue,
      alerts,
      OPTIONS,
    );

    assert.deepEqual(result.backlog, { count: 2, oldestAt: oldest });
    assert.deepEqual(alerts.sent, [
      { kind: "INCOMING_BACKLOG", count: 2, oldestAt: oldest.toISOString() },
    ]);
  });

  it("dossier de dépôt vide : ni lecture de la file ni alerte", async () => {
    const queue = new MemoryQueue();
    const alerts = new MemoryAlerts();

    const result = await sweepIncoming(lister([]), repository, queue, alerts, OPTIONS);

    assert.deepEqual(result, { queued: 0, relaunched: 0, backlog: null });
    assert.equal(queue.stateReads, 0);
    assert.equal(alerts.sent.length, 0);
  });
});
