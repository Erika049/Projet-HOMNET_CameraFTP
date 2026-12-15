import { ZipArchive, type ArchiverError } from "archiver";
import type { PortalImageRecord } from "./portal.repository";
import type { MinioStorageService } from "../../storage/minio-storage.service";

export async function createImagesArchive(
  images: PortalImageRecord[],
  storage: MinioStorageService,
): Promise<Buffer> {
  const archive = new ZipArchive({ zlib: { level: 0 } });
  const chunks: Buffer[] = [];
  const finished = new Promise<void>((resolve, reject) => {
    archive.on("data", (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
    archive.on("end", () => resolve());
    archive.on("error", (error: ArchiverError) => reject(error));
  });

  for (const [index, image] of images.entries()) {
    const stream = await storage.getObject(image.objectKey);
    archive.append(stream, {
      name: `${String(index + 1).padStart(3, "0")}-${archiveFileName(image)}`,
    });
  }

  archive.append(
    JSON.stringify(
      images.map((image) => ({
        id: image.id.toString(),
        cameraId: image.cameraId,
        camera: image.camera.name,
        capturedAt: (image.capturedAt ?? image.receivedAt).toISOString(),
        format: image.format,
        width: image.width,
        height: image.height,
        sizeBytes: image.sizeBytes,
      })),
      null,
      2,
    ),
    { name: "manifest.json" },
  );

  await Promise.all([archive.finalize(), finished]);
  return Buffer.concat(chunks);
}

function archiveFileName(image: PortalImageRecord): string {
  const date = (image.capturedAt ?? image.receivedAt).toISOString().replace(/[:.]/g, "-");
  const camera =
    image.camera.name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase() || "camera";
  return `${camera}-${date}.${image.format.toLowerCase()}`;
}
