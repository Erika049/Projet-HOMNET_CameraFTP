import { INCOMING_PREFIX, INGESTION_JOB_NAME, type IngestionJobData } from "@camera-ftp/shared";
import { createHash } from "node:crypto";

/** Objet du dossier de dépôt, tel que listé dans MinIO. */
export type IncomingObject = { key: string; size: number; lastModified: Date };

export interface IncomingLister {
  listIncoming(): AsyncIterable<IncomingObject>;
}

export interface SweepRepository {
  /** Compte de transfert et protocole de la caméra, ou null si la caméra n'existe plus. */
  transferAccountOf(cameraId: string): Promise<{ username: string; protocol: string } | null>;
}

/** Mêmes reprises que les dépôts signalés par l'API. */
export const SWEEP_JOB_OPTIONS = {
  attempts: 5,
  backoff: { type: "exponential" as const, delay: 5_000 },
  removeOnComplete: 1_000,
  removeOnFail: 5_000,
};

export interface SweepQueue {
  add(
    name: string,
    data: IngestionJobData,
    options: typeof SWEEP_JOB_OPTIONS & { jobId: string },
  ): Promise<unknown>;
}

const INCOMING_KEY = new RegExp(
  `^${INCOMING_PREFIX}/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/(.+[^/])$`,
);

/**
 * Rattrapage des dépôts non signalés : SFTPGo ne rejoue pas son appel à l'API si celle-ci est
 * indisponible. Les fichiers restés dans incoming/ au-delà de `minAgeMs` sont remis en file,
 * avec leur date de dépôt comme date de réception. L'identifiant de tâche dépend de la clé et
 * de la date de l'objet : un même fichier n'est remis en file qu'une fois.
 */
export async function sweepIncoming(
  lister: IncomingLister,
  repository: SweepRepository,
  queue: SweepQueue,
  options: { now: Date; minAgeMs: number },
): Promise<number> {
  const accounts = new Map<string, { username: string; protocol: string } | null>();
  let queued = 0;
  for await (const object of lister.listIncoming()) {
    const match = INCOMING_KEY.exec(object.key);
    // Les « dossiers » créés par la caméra sont des objets vides se terminant par « / ».
    if (!match) continue;
    if (options.now.getTime() - object.lastModified.getTime() < options.minAgeMs) continue;
    const [, cameraId, path] = match as unknown as [string, string, string];

    if (!accounts.has(cameraId))
      accounts.set(cameraId, await repository.transferAccountOf(cameraId));
    const account = accounts.get(cameraId);
    if (!account) continue;

    const digest = createHash("sha1").update(object.key).digest("hex").slice(0, 16);
    const eventId = `sweep-${digest}-${object.lastModified.getTime()}`;
    await queue.add(
      INGESTION_JOB_NAME,
      {
        eventId,
        cameraId,
        transferUsername: account.username,
        virtualPath: `/${path}`,
        objectKey: object.key,
        sizeBytes: object.size,
        protocol: account.protocol === "SFTP" ? "SFTP" : "FTP",
        receivedAt: object.lastModified.toISOString(),
      },
      { ...SWEEP_JOB_OPTIONS, jobId: eventId },
    );
    queued += 1;
  }
  return queued;
}
