import { HttpException, HttpStatus } from "@nestjs/common";
import { AppException } from "../../common/errors";
import type { CreateVideoRequestInput, VideoPreviewQuery } from "@camera-ftp/shared";
import { VideoPolicyService } from "./video-policy.service";
import type { VideoImage, VideoPolicyContext } from "./video.types";

const FROM = new Date("2026-12-06T07:00:00.000Z");
const TO = new Date("2026-12-06T18:00:00.000Z");
const NOW = new Date("2026-12-07T12:00:00.000Z");
const RETENTION_START = new Date("2026-09-01T00:00:00.000Z");
const CLIENT_ID = "3d0f0a34-4a8a-4e9d-b9c4-9e6d8f2c4b11";
const CAMERA_ID = "6f1c2a10-0f4a-4d1e-8b37-1a2b3c4d5e02";

function imageAt(capturedAt: Date): VideoImage {
  return { id: `image-${capturedAt.getTime()}`, capturedAt, available: true };
}

function imagesAt(start: Date, count: number, intervalSeconds: number): VideoImage[] {
  return Array.from({ length: count }, (_, index) =>
    imageAt(new Date(start.getTime() + index * intervalSeconds * 1_000)),
  );
}

function context(overrides: Partial<VideoPolicyContext> = {}): VideoPolicyContext {
  return {
    clientId: CLIENT_ID,
    camera: {
      id: CAMERA_ID,
      clientId: CLIENT_ID,
      name: "Chantier Bonapriso - Grue",
      captureIntervalSeconds: 3,
    },
    images: imagesAt(FROM, 60, 3),
    existingVideo: null,
    quota: {
      maxConcurrentGenerations: 2,
      activeGenerations: 0,
      maxVideos: 50,
      totalVideos: 0,
    },
    retentionStart: RETENTION_START,
    maxPeriodHours: 24,
    now: NOW,
    ...overrides,
  };
}

function previewInput(): VideoPreviewQuery {
  return {
    cameraId: CAMERA_ID,
    from: FROM.toISOString(),
    to: TO.toISOString(),
    cadence: 15,
  };
}

function createInput(overrides: Partial<CreateVideoRequestInput> = {}): CreateVideoRequestInput {
  return {
    ...previewInput(),
    regenerate: false,
    ...overrides,
  };
}

function expectRuleError(action: () => void, status: HttpStatus, code: string): void {
  try {
    action();
    throw new Error("Une erreur métier était attendue.");
  } catch (error) {
    expect(error).toBeInstanceOf(HttpException);
    const exception = error as HttpException;
    expect(exception.getStatus()).toBe(status);
    expect(exception.getResponse()).toMatchObject({ code });
  }
}

describe("VideoPolicyService", () => {
  const service = new VideoPolicyService();

  it("calcule l'aperçu d'une période complète", () => {
    const preview = service.buildPreview(previewInput(), context());

    expect(preview.imageCount).toBe(60);
    expect(preview.estimatedDurationSeconds).toBe(4);
    expect(preview.missingRanges).toEqual([]);
    expect(preview.existingVideo).toBeNull();
  });

  it("joint la vidéo existante à l'aperçu avec la caméra", () => {
    const preview = service.buildPreview(
      previewInput(),
      context({
        existingVideo: {
          id: "request-1",
          name: "Grue hier",
          from: FROM,
          to: TO,
          cadence: 15,
          status: "COMPLETED",
        },
      }),
    );

    expect(preview.existingVideo).toEqual({
      id: "request-1",
      name: "Grue hier",
      cameraId: CAMERA_ID,
      cameraName: "Chantier Bonapriso - Grue",
      from: FROM.toISOString(),
      to: TO.toISOString(),
      cadence: 15,
      status: "COMPLETED",
    });
  });

  it("signale les plages sans image sans bloquer la création", () => {
    const images = [imageAt(FROM), imageAt(new Date(FROM.getTime() + 3_000)), imageAt(TO)];

    const preview = service.buildPreview(previewInput(), context({ images }));

    expect(preview.missingRanges).toEqual([
      {
        from: new Date(FROM.getTime() + 3_000).toISOString(),
        to: TO.toISOString(),
      },
    ]);
  });

  it("refuse une caméra d'un autre client en 404", () => {
    const otherClientCamera = {
      ...context().camera,
      clientId: "4e1f1b45-5b9b-4f0e-a0d5-0f7e9a3d5c22",
    };

    expectRuleError(
      () => service.buildPreview(previewInput(), context({ camera: otherClientCamera })),
      HttpStatus.NOT_FOUND,
      "CAMERA_NOT_FOUND",
    );
  });

  it("refuse une période sans image", () => {
    expectRuleError(
      () => service.assertCanCreate(createInput(), context({ images: [] })),
      HttpStatus.UNPROCESSABLE_ENTITY,
      "NO_IMAGES",
    );
  });

  it("refuse une vidéo existante sauf en cas de régénération", () => {
    const existingVideo = {
      id: "video-002",
      name: "Grue hier",
      from: FROM,
      to: TO,
      cadence: 15 as const,
      status: "COMPLETED" as const,
    };

    expectRuleError(
      () => service.assertCanCreate(createInput(), context({ existingVideo })),
      HttpStatus.CONFLICT,
      "VIDEO_ALREADY_EXISTS",
    );

    expect(() =>
      service.assertCanCreate(createInput({ regenerate: true }), context({ existingVideo })),
    ).not.toThrow();
  });

  it("refuse une génération simultanée au-delà du quota", () => {
    expectRuleError(
      () =>
        service.assertCanCreate(
          createInput(),
          context({
            quota: {
              maxConcurrentGenerations: 2,
              activeGenerations: 2,
              maxVideos: 50,
              totalVideos: 10,
            },
          }),
        ),
      HttpStatus.TOO_MANY_REQUESTS,
      "TOO_MANY_GENERATIONS",
    );
  });

  it("refuse une nouvelle vidéo au-delà du quota total", () => {
    expectRuleError(
      () =>
        service.assertCanCreate(
          createInput(),
          context({
            quota: {
              maxConcurrentGenerations: 2,
              activeGenerations: 0,
              maxVideos: 50,
              totalVideos: 50,
            },
          }),
        ),
      HttpStatus.TOO_MANY_REQUESTS,
      "VIDEO_LIMIT_REACHED",
    );
  });

  it("refuse une période future ou hors conservation", () => {
    const futureTo = new Date(NOW.getTime() + 3_600_000);

    expectRuleError(
      () =>
        service.assertCanCreate(
          createInput({
            from: "2026-12-07T06:00:00.000Z",
            to: futureTo.toISOString(),
          }),
          context(),
        ),
      HttpStatus.UNPROCESSABLE_ENTITY,
      "PERIOD_IN_FUTURE",
    );

    expectRuleError(
      () =>
        service.assertCanCreate(
          createInput({
            from: "2026-08-01T07:00:00.000Z",
            to: "2026-08-01T18:00:00.000Z",
          }),
          context(),
        ),
      HttpStatus.UNPROCESSABLE_ENTITY,
      "PERIOD_UNAVAILABLE",
    );
  });

  it("refuse une période de plus de 24 heures", () => {
    expectRuleError(
      () =>
        service.assertCanCreate(
          createInput({
            from: "2026-12-05T07:00:00.000Z",
            to: "2026-12-06T08:00:00.000Z",
          }),
          context(),
        ),
      HttpStatus.UNPROCESSABLE_ENTITY,
      "PERIOD_TOO_LONG",
    );
  });

  it("applique la période maximale de l'offre (Standard : 12 h) avec un message explicite", () => {
    const input = createInput({ from: "2026-12-06T05:00:00.000Z", to: "2026-12-06T18:00:00.000Z" });
    try {
      service.assertCanCreate(input, context({ maxPeriodHours: 12 }));
      throw new Error("Une erreur métier était attendue.");
    } catch (error) {
      // AppException : le code et le message parviennent tels quels au portail (§9.6).
      expect(error).toBeInstanceOf(AppException);
      expect((error as AppException).code).toBe("PERIOD_TOO_LONG");
      expect((error as AppException).message).toBe(
        "La période demandée dépasse la durée maximale de votre offre (12 h).",
      );
    }
    expect(() =>
      service.assertCanCreate(
        createInput({ from: "2026-12-06T06:00:00.000Z", to: "2026-12-06T18:00:00.000Z" }),
        context({
          maxPeriodHours: 12,
          images: imagesAt(new Date("2026-12-06T06:00:00.000Z"), 5, 60),
        }),
      ),
    ).not.toThrow();
  });

  it("période sans image : message explicite transmis au client", () => {
    try {
      service.assertCanCreate(createInput(), context({ images: [] }));
    } catch (error) {
      expect(error).toBeInstanceOf(AppException);
      expect((error as AppException).message).toContain("Aucune image n'est disponible");
    }
    expect.assertions(2);
  });
});
