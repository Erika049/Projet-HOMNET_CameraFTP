import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { IngestionJobData } from "@camera-ftp/shared";
import { type IncomingObject, sweepIncoming } from "./ingestion-sweep";

const CAMERA_ID = "da5a88a1-397d-4a10-bb8e-7b5cecf9ef1a";
const NOW = new Date("2026-12-16T10:00:00.000Z");

function lister(objects: IncomingObject[]) {
  return {
    async *listIncoming() {
      yield* objects;
    },
  };
}

describe("sweepIncoming", () => {
  it("remet en file les dépôts anciens, une seule fois, et ignore les dossiers et dépôts récents", async () => {
    const added: { data: IngestionJobData; jobId: string }[] = [];
    const queue = {
      async add(
        _name: string,
        data: IngestionJobData,
        options: { jobId: string; attempts: number },
      ) {
        assert.equal(options.attempts, 5);
        added.push({ data, jobId: options.jobId });
      },
    };
    const old = new Date("2026-12-16T09:50:00.000Z");
    const objects = [
      { key: `incoming/${CAMERA_ID}/img.jpg`, size: 100, lastModified: old },
      { key: `incoming/${CAMERA_ID}/sous/dossier/`, size: 0, lastModified: old },
      {
        key: `incoming/${CAMERA_ID}/recent.jpg`,
        size: 100,
        lastModified: new Date("2026-12-16T09:59:30Z"),
      },
      { key: "incoming/pas-un-uuid/x.jpg", size: 1, lastModified: old },
      {
        key: "incoming/00000000-0000-4000-8000-000000000000/orphelin.jpg",
        size: 1,
        lastModified: old,
      },
    ];
    const repository = {
      async transferAccountOf(cameraId: string) {
        return cameraId === CAMERA_ID ? { username: "cam7i5e2xrmz", protocol: "FTPS" } : null;
      },
    };

    const queued = await sweepIncoming(lister(objects), repository, queue, {
      now: NOW,
      minAgeMs: 120_000,
    });

    assert.equal(queued, 1);
    assert.deepEqual(added[0]?.data, {
      eventId: added[0]?.jobId,
      cameraId: CAMERA_ID,
      transferUsername: "cam7i5e2xrmz",
      virtualPath: "/img.jpg",
      objectKey: `incoming/${CAMERA_ID}/img.jpg`,
      sizeBytes: 100,
      protocol: "FTP",
      receivedAt: old.toISOString(),
    });
    assert.match(added[0]?.jobId ?? "", /^sweep-[0-9a-f]{16}-\d+$/);

    // Même objet au passage suivant : même identifiant de tâche (BullMQ ne le rajoute pas).
    await sweepIncoming(lister(objects), repository, queue, { now: NOW, minAgeMs: 120_000 });
    assert.equal(added[1]?.jobId, added[0]?.jobId);
  });
});
