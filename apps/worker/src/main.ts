import "./load-env";
import { PrismaClient } from "@prisma/client";
import {
  TIMELAPSE_QUEUE,
  VIDEO_CADENCES,
  type TimelapseJobData,
  type VideoCadence,
} from "@camera-ftp/shared";
import { Worker } from "bullmq";
import IORedis from "ioredis";
import { Client as MinioClient } from "minio";
import { FfmpegRunner } from "./lib/ffmpeg-runner";
import { MinioObjectStorage } from "./lib/minio-object-storage";
import { PrismaTimelapseRepository } from "./queues/timelapse/prisma-timelapse.repository";
import { TimelapseProcessor } from "./queues/timelapse/timelapse.processor";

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

  const processor = new TimelapseProcessor(
    new PrismaTimelapseRepository(prisma),
    storage,
    new FfmpegRunner(),
    { tempRoot: process.env.WORKER_TMP_DIR || undefined },
  );

  const worker = new Worker(
    TIMELAPSE_QUEUE,
    async (job) => processor.process(timelapseJobData(job.data)),
    {
      connection,
      concurrency: integerFromEnv("TIMELAPSE_CONCURRENCY", 2),
    },
  );

  let shuttingDown = false;

  async function shutdown(): Promise<void> {
    if (shuttingDown) return;
    shuttingDown = true;
    await worker.close();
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

  console.info("Worker Camera FTP démarré sur la file timelapse.");
}

void start().catch((error: unknown) => {
  console.error("Impossible de démarrer le worker Camera FTP.", error);
  process.exitCode = 1;
});
