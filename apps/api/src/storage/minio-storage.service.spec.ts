jest.mock("minio", () => ({
  Client: jest.fn().mockImplementation(() => ({
    presignedGetObject: jest.fn(),
  })),
}));

import { Client } from "minio";
import { MinioStorageService } from "./minio-storage.service";

type MinioClientMock = {
  presignedGetObject: jest.Mock;
};

function createService(): { service: MinioStorageService; client: MinioClientMock } {
  const service = new MinioStorageService();
  const client = (Client as unknown as jest.Mock).mock.results.at(-1)?.value as
    MinioClientMock | undefined;
  if (!client) throw new Error("Client MinIO non construit.");
  return { service, client };
}

describe("MinioStorageService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.MINIO_BUCKET;
    delete process.env.MINIO_REGION;
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("signe une URL de lecture dans le bucket par défaut", async () => {
    const { service, client } = createService();
    client.presignedGetObject.mockResolvedValue("https://minio.local/play");

    await expect(service.playbackUrl("clients/client-1/videos/video-1.mp4")).resolves.toBe(
      "https://minio.local/play",
    );
    expect(client.presignedGetObject).toHaveBeenCalledWith(
      "cameraftp",
      "clients/client-1/videos/video-1.mp4",
      3_600,
    );
  });

  it("signe un téléchargement avec un nom de fichier UTF-8", async () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-12-08T12:00:00.000Z"));
    const { service, client } = createService();
    client.presignedGetObject.mockResolvedValue("https://minio.local/download");

    await expect(
      service.downloadLink("clients/client-1/videos/video-1.mp4", "Résumé vidéo.mp4"),
    ).resolves.toEqual({
      url: "https://minio.local/download",
      fileName: "Résumé vidéo.mp4",
      expiresAt: "2026-12-08T13:00:00.000Z",
    });
    expect(client.presignedGetObject).toHaveBeenCalledWith(
      "cameraftp",
      "clients/client-1/videos/video-1.mp4",
      3_600,
      {
        "response-content-disposition":
          "attachment; filename*=UTF-8''R%C3%A9sum%C3%A9%20vid%C3%A9o.mp4",
      },
    );
  });

  it("utilise le bucket configuré", async () => {
    process.env.MINIO_BUCKET = "bucket-recette";
    const { service, client } = createService();
    client.presignedGetObject.mockResolvedValue("https://minio.local/play");

    await service.playbackUrl("video.mp4");

    expect(client.presignedGetObject).toHaveBeenCalledWith("bucket-recette", "video.mp4", 3_600);
  });

  it("déclare la région pour signer les URL sans interroger MinIO", () => {
    createService();

    expect(Client).toHaveBeenLastCalledWith(expect.objectContaining({ region: "us-east-1" }));
  });

  it("utilise la région configurée", () => {
    process.env.MINIO_REGION = "eu-west-1";
    createService();

    expect(Client).toHaveBeenLastCalledWith(expect.objectContaining({ region: "eu-west-1" }));
  });
});
