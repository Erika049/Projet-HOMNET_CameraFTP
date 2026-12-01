import "./load-env";
import { Worker } from "bullmq";
import IORedis from "ioredis";

const connection = new IORedis(process.env.REDIS_URL ?? "redis://localhost:6379", {
  maxRetriesPerRequest: null,
});

const worker = new Worker(
  "timelapse",
  async (job) => {
    console.log(`Job ${job.id ?? "inconnu"} (${job.name}) reçu`);
  },
  { connection },
);

worker.on("completed", (job) => {
  console.log(`Job ${job.id ?? "inconnu"} terminé`);
});

worker.on("failed", (job, error) => {
  console.error(`Job ${job?.id ?? "inconnu"} échoué`, error);
});

async function shutdown(): Promise<void> {
  await worker.close();
  await connection.quit();
}

process.on("SIGINT", () => {
  void shutdown();
});

process.on("SIGTERM", () => {
  void shutdown();
});

console.log("Worker Camera FTP démarré sur la file timelapse");
