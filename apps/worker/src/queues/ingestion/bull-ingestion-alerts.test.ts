import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CameraAlert } from "@camera-ftp/shared";
import { BullIngestionAlerts, cameraAlertJobId } from "./bull-ingestion-alerts";

const CAMERA_ID = "da5a88a1-397d-4a10-bb8e-7b5cecf9ef1a";
const CLIENT_ID = "b4f2c1d8-2f1a-4f6c-9d3e-7a1b2c3d4e5f";
const GB = 1024 ** 3;

describe("alertes de limite d'offre (CAM-11)", () => {
  const at = (iso: string) => new Date(iso);
  const rate: CameraAlert = { kind: "RATE_LIMITED", cameraId: CAMERA_ID, minCaptureIntervalSec: 3 };

  it("une alerte de caméra par heure : même identifiant dans l'heure, nouveau ensuite", () => {
    const first = cameraAlertJobId(rate, at("2026-12-16T09:00:01Z"));
    assert.equal(first, cameraAlertJobId(rate, at("2026-12-16T09:59:59Z")));
    assert.notEqual(first, cameraAlertJobId(rate, at("2026-12-16T10:00:00Z")));
    assert.doesNotMatch(first, /:/, "BullMQ refuse « : » dans un identifiant personnalisé");
  });

  it("fréquence et résolution d'une même caméra sont signalées séparément", () => {
    const resolution: CameraAlert = {
      kind: "RESOLUTION_EXCEEDED",
      cameraId: CAMERA_ID,
      width: 2560,
      height: 1440,
      maxWidth: 1920,
      maxHeight: 1080,
    };
    const now = at("2026-12-16T09:00:00Z");
    assert.notEqual(cameraAlertJobId(rate, now), cameraAlertJobId(resolution, now));
  });

  it("stockage : un palier 90 % puis un palier 100 % par jour", () => {
    const now = at("2026-12-16T09:00:00Z");
    const storage = (usedBytes: number): CameraAlert => ({
      kind: "STORAGE_THRESHOLD",
      clientId: CLIENT_ID,
      usedBytes,
      quotaBytes: 5 * GB,
    });
    const threshold = cameraAlertJobId(storage(4.6 * GB), now);
    assert.equal(threshold, cameraAlertJobId(storage(4.9 * GB), now));
    assert.match(threshold, /-90-/);
    assert.match(cameraAlertJobId(storage(5 * GB), now), /-100-/);
  });

  it("réception bloquée (CAM-12) : une alerte par heure, quel que soit le nombre de fichiers", () => {
    const backlog = (count: number): CameraAlert => ({
      kind: "INCOMING_BACKLOG",
      count,
      oldestAt: "2026-12-16T08:00:00.000Z",
    });
    const first = cameraAlertJobId(backlog(2), at("2026-12-16T09:00:01Z"));
    assert.equal(first, cameraAlertJobId(backlog(7), at("2026-12-16T09:59:59Z")));
    assert.notEqual(first, cameraAlertJobId(backlog(2), at("2026-12-16T10:00:00Z")));
    assert.doesNotMatch(first, /:/);
  });

  it("dépose l'alerte dans la file avec son identifiant de période", async () => {
    const added: { name: string; data: unknown; opts: { jobId?: string } }[] = [];
    const queue = {
      add: async (name: string, data: unknown, opts: { jobId?: string }) => {
        added.push({ name, data, opts });
        return {} as never;
      },
    };
    await new BullIngestionAlerts(queue, () => at("2026-12-16T09:00:00Z")).send(rate);
    assert.equal(added[0]?.name, "plan-limit");
    assert.deepEqual(added[0]?.data, rate);
    assert.equal(added[0]?.opts.jobId, cameraAlertJobId(rate, at("2026-12-16T09:00:00Z")));
  });
});
