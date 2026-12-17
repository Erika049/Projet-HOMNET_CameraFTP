import {
  type CameraAlert,
  INCOMING_PREFIX,
  INGESTION_JOB_NAME,
  INGESTION_JOB_OPTIONS,
  type IngestionJobData,
} from "@camera-ftp/shared";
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

/** Tâche de réception définitivement échouée, relançable. */
export interface FailedIngestionJob {
  retry(): Promise<void>;
}

export interface SweepQueue {
  add(
    name: string,
    data: IngestionJobData,
    options: typeof INGESTION_JOB_OPTIONS & { jobId: string },
  ): Promise<unknown>;
  /** Clés des fichiers dont une tâche attend, patiente avant une reprise ou s'exécute. */
  pendingObjectKeys(): Promise<Set<string>>;
  /** Tâches qui ont épuisé leurs tentatives, par clé de fichier. */
  failedJobsByObjectKey(): Promise<Map<string, FailedIngestionJob>>;
}

export interface SweepAlerts {
  send(alert: CameraAlert): Promise<void>;
}

export type SweepResult = {
  /** Fichiers non signalés par SFTPGo, mis en file. */
  queued: number;
  /** Tâches échouées (panne plus longue que les reprises) relancées. */
  relaunched: number;
  /** Fichiers présents depuis plus que le délai d'alerte, et le plus ancien. */
  backlog: { count: number; oldestAt: Date } | null;
};

const INCOMING_KEY = new RegExp(
  `^${INCOMING_PREFIX}/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/(.+[^/])$`,
);

/**
 * Rattrapage de la réception (CAM-12, §15.4 : aucune perte silencieuse d'image). Tout fichier
 * resté dans incoming/ au-delà de `minAgeMs` est repris :
 * - déjà en file (reprise en attente) : laissé à sa tâche ;
 * - tâche définitivement échouée (base ou MinIO indisponible plus longtemps que les reprises) :
 *   la tâche est relancée avec ses tentatives remises à zéro ;
 * - jamais signalé (API indisponible au moment du dépôt, SFTPGo ne rejoue pas son appel) : mis
 *   en file avec sa date de dépôt comme date de réception. L'identifiant de tâche dépend de la
 *   clé et de la date de l'objet : un même fichier n'est mis en file qu'une fois.
 * Les fichiers plus anciens que `backlogAlertMs` signalent une réception bloquée : HOMNET est
 * prévenu.
 */
export async function sweepIncoming(
  lister: IncomingLister,
  repository: SweepRepository,
  queue: SweepQueue,
  alerts: SweepAlerts,
  options: { now: Date; minAgeMs: number; backlogAlertMs: number },
): Promise<SweepResult> {
  const accounts = new Map<string, { username: string; protocol: string } | null>();
  const result: SweepResult = { queued: 0, relaunched: 0, backlog: null };
  let pending: Set<string> | null = null;
  let failed: Map<string, FailedIngestionJob> | null = null;

  for await (const object of lister.listIncoming()) {
    const match = INCOMING_KEY.exec(object.key);
    // Les « dossiers » créés par la caméra sont des objets vides se terminant par « / ».
    if (!match) continue;
    const age = options.now.getTime() - object.lastModified.getTime();
    if (age < options.minAgeMs) continue;
    const [, cameraId, path] = match as unknown as [string, string, string];

    if (!accounts.has(cameraId))
      accounts.set(cameraId, await repository.transferAccountOf(cameraId));
    const account = accounts.get(cameraId);
    if (!account) continue;

    if (age >= options.backlogAlertMs) {
      const oldestAt =
        result.backlog && result.backlog.oldestAt < object.lastModified
          ? result.backlog.oldestAt
          : object.lastModified;
      result.backlog = { count: (result.backlog?.count ?? 0) + 1, oldestAt };
    }

    // États de la file lus une seule fois, et seulement s'il y a un fichier à reprendre.
    pending ??= await queue.pendingObjectKeys();
    failed ??= await queue.failedJobsByObjectKey();
    if (pending.has(object.key)) continue;
    const failedJob = failed.get(object.key);
    if (failedJob) {
      await failedJob.retry();
      result.relaunched += 1;
      continue;
    }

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
      { ...INGESTION_JOB_OPTIONS, jobId: eventId },
    );
    result.queued += 1;
  }

  if (result.backlog) {
    await alerts.send({
      kind: "INCOMING_BACKLOG",
      count: result.backlog.count,
      oldestAt: result.backlog.oldestAt.toISOString(),
    });
  }
  return result;
}
