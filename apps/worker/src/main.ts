import "./load-env";
import { PrismaClient } from "@prisma/client";
import {
  CAMERA_ALERTS_QUEUE,
  INCOMING_BACKLOG_ALERT_MINUTES,
  INGESTION_QUEUE,
  ingestionJobDataSchema,
  type IngestionJobData,
  TIMELAPSE_QUEUE,
  VIDEO_CADENCES,
  VIDEO_EVENTS_QUEUE,
  type TimelapseJobData,
  type VideoCadence,
} from "@camera-ftp/shared";
import { Queue, UnrecoverableError, Worker } from "bullmq";
import IORedis from "ioredis";
import { Client as MinioClient } from "minio";
import { FfmpegRunner } from "./lib/ffmpeg-runner";
import { MinioObjectStorage } from "./lib/minio-object-storage";
import {
  IngestionProcessor,
  InvalidIngestionJobError,
} from "./queues/ingestion/ingestion.processor";
import { BullIngestionAlerts } from "./queues/ingestion/bull-ingestion-alerts";
import { BullSweepQueue } from "./queues/ingestion/bull-sweep-queue";
import { sweepIncoming } from "./queues/ingestion/ingestion-sweep";
import { PrismaIngestionRepository } from "./queues/ingestion/prisma-ingestion.repository";
import { PrismaTimelapseRepository } from "./queues/timelapse/prisma-timelapse.repository";
import { BullTimelapseEvents } from "./queues/timelapse/bull-timelapse-events";
import {
  TimelapseEngineUnavailableError,
  TimelapseProcessor,
} from "./queues/timelapse/timelapse.processor";

function integerFromEnv(name: string, fallback: number): number {
  const value = Number(process.env[name] ?? fallback);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

function timelapseJobData(value: unknown): TimelapseJobData {
  if (typeof value !== "object" || value === null) {
    throw new Error("Les données du job timelapse sont invalides.");
  }

  const data = value as Record<string, unknown>;
  if (
    typeof data.requestId !== "string" ||
    typeof data.clientId !== "string" ||
    typeof data.cameraId !== "string" ||
    typeof data.from !== "string" ||
    typeof data.to !== "string" ||
    !Number.isFinite(Date.parse(data.from)) ||
    !Number.isFinite(Date.parse(data.to)) ||
    typeof data.fps !== "number" ||
    !VIDEO_CADENCES.includes(data.fps as VideoCadence)
  ) {
    throw new Error("Les données du job timelapse sont invalides.");
  }

  return {
    requestId: data.requestId,
    clientId: data.clientId,
    cameraId: data.cameraId,
    from: data.from,
    to: data.to,
    fps: data.fps as VideoCadence,
  };
}

async function start(): Promise<void> {
  const prisma = new PrismaClient();
  const connection = new IORedis(process.env.REDIS_URL ?? "redis://localhost:6379", {
    maxRetriesPerRequest: null,
  });
  const minio = new MinioClient({
    endPoint: process.env.MINIO_ENDPOINT ?? "localhost",
    port: integerFromEnv("MINIO_PORT", 9000),
    useSSL: process.env.MINIO_USE_SSL === "true",
    accessKey: process.env.MINIO_ACCESS_KEY ?? "",
    secretKey: process.env.MINIO_SECRET_KEY ?? "",
  });

  const storage = new MinioObjectStorage(
    minio,
    process.env.MINIO_BUCKET ?? "cameraftp",
    process.env.MINIO_REGION ?? "us-east-1",
  );

  try {
    await storage.ensureBucket();
  } catch (error) {
    await prisma.$disconnect();
    await connection.quit();
    throw error;
  }

  const ffmpeg = new FfmpegRunner();
  // Sans FFmpeg, chaque vidéo échouerait : l'erreur est signalée dès le démarrage.
  try {
    console.info(`Moteur vidéo : ${await ffmpeg.version()}.`);
  } catch (error) {
    console.error(`Moteur vidéo indisponible : ${(error as Error).message}`);
  }

  const videoEventsQueue = new Queue(VIDEO_EVENTS_QUEUE, { connection });
  const processor = new TimelapseProcessor(
    new PrismaTimelapseRepository(prisma),
    storage,
    ffmpeg,
    new BullTimelapseEvents(videoEventsQueue),
    { tempRoot: process.env.WORKER_TMP_DIR || undefined },
  );

  const worker = new Worker(
    TIMELAPSE_QUEUE,
    async (job) => {
      // attemptsMade : tentatives déjà échouées ; la dernière rend l'échec définitif.
      const final = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
      try {
        return await processor.process(timelapseJobData(job.data), { final });
      } catch (error) {
        if (error instanceof TimelapseEngineUnavailableError) {
          throw new UnrecoverableError(error.message);
        }
        throw error;
      }
    },
    {
      connection,
      concurrency: integerFromEnv("TIMELAPSE_CONCURRENCY", 2),
    },
  );

  const ingestionRepository = new PrismaIngestionRepository(prisma);
  const cameraAlertsQueue = new Queue(CAMERA_ALERTS_QUEUE, { connection });
  const ingestionAlerts = new BullIngestionAlerts(cameraAlertsQueue);
  const ingestion = new IngestionProcessor(
    ingestionRepository,
    storage,
    ingestionAlerts,
    {
      retentionTotalDays: integerFromEnv("RETENTION_TOTAL_DAYS", 97),
    },
  );
  const ingestionWorker = new Worker(
    INGESTION_QUEUE,
    async (job) => {
      const data = ingestionJobDataSchema.safeParse(job.data);
      if (!data.success) throw new UnrecoverableError("Les données du dépôt sont invalides.");
      try {
        return await ingestion.process(data.data);
      } catch (error) {
        if (error instanceof InvalidIngestionJobError) throw new UnrecoverableError(error.message);
        throw error;
      }
    },
    { connection, concurrency: integerFromEnv("INGESTION_CONCURRENCY", 4) },
  );

  ingestionWorker.on("completed", (job, result: { outcome?: string } | undefined) => {
    console.info(`Dépôt ${job.id ?? "inconnu"} contrôlé : ${result?.outcome ?? "?"}.`);
  });
  ingestionWorker.on("failed", (job, error) => {
    console.error(`Dépôt ${job?.id ?? "inconnu"} non contrôlé.`, error.message);
  });
  ingestionWorker.on("error", (error) => {
    console.error("Erreur du worker de réception.", error);
  });

  // Rattrapage (CAM-12) : dépôts non signalés par SFTPGo, tâches échouées après une panne
  // plus longue que les reprises, alerte si des fichiers restent bloqués dans incoming/.
  const ingestionQueue = new Queue<IngestionJobData>(INGESTION_QUEUE, { connection });
  const sweepQueue = new BullSweepQueue(ingestionQueue);
  const sweepEveryMs = integerFromEnv("INGESTION_SWEEP_INTERVAL_SECONDS", 300) * 1_000;
  let sweeping = false;
  const sweep = async (): Promise<void> => {
    if (sweeping) return;
    sweeping = true;
    try {
      const result = await sweepIncoming(storage, ingestionRepository, sweepQueue, ingestionAlerts, {
        now: new Date(),
        minAgeMs: 2 * 60 * 1_000,
        backlogAlertMs: INCOMING_BACKLOG_ALERT_MINUTES * 60 * 1_000,
      });
      if (result.queued > 0) console.info(`Rattrapage : ${result.queued} dépôt(s) remis en file.`);
      if (result.relaunched > 0) {
        console.info(`Rattrapage : ${result.relaunched} dépôt(s) en échec relancé(s).`);
      }
      if (result.backlog) {
        console.warn(
          `Réception bloquée : ${result.backlog.count} fichier(s) en attente depuis le ${result.backlog.oldestAt.toISOString()}.`,
        );
      }
    } catch (error) {
      console.error("Rattrapage des dépôts impossible.", error);
    } finally {
      sweeping = false;
    }
  };
  void sweep();
  const sweepTimer = setInterval(() => void sweep(), sweepEveryMs);

  let shuttingDown = false;

  async function shutdown(): Promise<void> {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(sweepTimer);
    await Promise.all([
      worker.close(),
      ingestionWorker.close(),
      ingestionQueue.close(),
      cameraAlertsQueue.close(),
      videoEventsQueue.close(),
    ]);
    await prisma.$disconnect();
    await connection.quit();
  }

  worker.on("completed", (job) => {
    console.info(`Job timelapse ${job.id ?? "inconnu"} terminé.`);
  });

  worker.on("failed", (job, error) => {
    console.error(`Job timelapse ${job?.id ?? "inconnu"} échoué.`, error);
  });

  worker.on("error", (error) => {
    console.error("Erreur du worker timelapse.", error);
  });

  process.on("SIGINT", () => {
    void shutdown();
  });

  process.on("SIGTERM", () => {
    void shutdown();
  });

  console.info("Worker Camera FTP démarré sur les files timelapse et ingestion.");
}

void start().catch((error: unknown) => {
  console.error("Impossible de démarrer le worker Camera FTP.", error);
  process.exitCode = 1;
});
