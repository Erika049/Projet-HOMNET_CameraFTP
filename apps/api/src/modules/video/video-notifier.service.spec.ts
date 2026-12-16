import type { PrismaService } from "../../database/prisma.service";
import type { NotificationsService } from "../notifications/notifications.service";
import { EVENT_TEMPLATES } from "../notifications/templates";
import { failureReason, formatPeriod, VideoNotifierService } from "./video-notifier.service";
import { VideoPresenter } from "./video.presenter";
import { retentionStart } from "./video.service";

const VIDEO_ID = "8a7b6c5d-4e3f-4a2b-9c1d-0e9f8a7b6c5d";
const CLIENT_ID = "3d0f0a34-4a8a-4e9d-b9c4-9e6d8f2c4b11";

function video(overrides: Record<string, unknown> = {}) {
  return {
    id: VIDEO_ID,
    clientId: CLIENT_ID,
    name: "Grue – 16 déc",
    status: "COMPLETED",
    periodStart: new Date("2026-12-16T07:00:00.000Z"),
    periodEnd: new Date("2026-12-16T08:10:00.000Z"),
    missingImageCount: 0,
    warning: null,
    errorMessage: null,
    camera: { name: "Chantier Bonapriso" },
    ...overrides,
  };
}

function setup(record: ReturnType<typeof video> | null) {
  const prisma = { timelapseVideo: { findFirst: jest.fn().mockResolvedValue(record) } };
  const notifications = { notify: jest.fn().mockResolvedValue([]) };
  const service = new VideoNotifierService(
    prisma as unknown as PrismaService,
    notifications as unknown as NotificationsService,
    new VideoPresenter({} as never),
  );
  return { service, notifications };
}

describe("VideoNotifierService (§9.4)", () => {
  it("vidéo prête : prévient le client avec la caméra et la période (heure de Douala)", async () => {
    const { service, notifications } = setup(video());
    await service.handle({ kind: "READY", requestId: VIDEO_ID });
    const input = notifications.notify.mock.calls[0][0];
    expect(input).toMatchObject({
      event: "video.ready",
      clientId: CLIENT_ID,
      payload: {
        videoName: "Grue – 16 déc",
        cameraName: "Chantier Bonapriso",
        period: "16/12/2026 08:00 → 09:10",
        warning: "",
      },
      dedupeKey: `video:${VIDEO_ID}`,
    });
    expect(EVENT_TEMPLATES["video.ready"].render(input.payload).text).not.toContain("Attention");
  });

  it("vidéo partielle : l'avertissement des images manquantes figure dans le message", async () => {
    const { service, notifications } = setup(
      video({ status: "COMPLETED_WITH_WARNINGS", missingImageCount: 4 }),
    );
    await service.handle({ kind: "READY", requestId: VIDEO_ID });
    const input = notifications.notify.mock.calls[0][0];
    expect(EVENT_TEMPLATES["video.ready"].render(input.payload).text).toContain(
      "Attention : 4 images manquantes sur la période.",
    );
  });

  it("échec : motif compréhensible, sans point final doublé", async () => {
    const { service, notifications } = setup(
      video({
        status: "FAILED",
        errorMessage: "Le montage de la vidéo a échoué. Vous pouvez relancer la demande.",
      }),
    );
    await service.handle({ kind: "FAILED", requestId: VIDEO_ID });
    const input = notifications.notify.mock.calls[0][0];
    expect(input.event).toBe("video.failed");
    expect(EVENT_TEMPLATES["video.failed"].render(input.payload).text).toBe(
      "Le timelapse « Grue – 16 déc » n'a pas pu être généré : Le montage de la vidéo a échoué. Vous pouvez relancer la demande.",
    );
  });

  it("événement périmé (vidéo supprimée ou relancée) : rien n'est envoyé", async () => {
    const deleted = setup(null);
    await deleted.service.handle({ kind: "READY", requestId: VIDEO_ID });
    expect(deleted.notifications.notify).not.toHaveBeenCalled();

    const relaunched = setup(video({ status: "PROCESSING" }));
    await relaunched.service.handle({ kind: "FAILED", requestId: VIDEO_ID });
    expect(relaunched.notifications.notify).not.toHaveBeenCalled();
  });

  it("période sur deux jours : dates de début et de fin affichées", () => {
    expect(
      formatPeriod(new Date("2026-12-16T22:00:00.000Z"), new Date("2026-12-17T01:00:00.000Z")),
    ).toBe("16/12/2026 23:00 → 17/12/2026 02:00");
  });
});

describe("failureReason", () => {
  it("retire l'invitation à relancer, déjà présente dans le message", () => {
    expect(
      failureReason(
        "Le service de montage vidéo est momentanément indisponible. L'équipe HOMNET est prévenue ; vous pourrez relancer la demande.",
      ),
    ).toBe(
      "Le service de montage vidéo est momentanément indisponible. L'équipe HOMNET est prévenue",
    );
    expect(failureReason("Aucune image n'est plus disponible sur cette période.")).toBe(
      "Aucune image n'est plus disponible sur cette période",
    );
    expect(failureReason(null)).toBe("");
  });
});

describe("retentionStart", () => {
  it("minuit à Douala, il y a N jours (même fenêtre que la galerie)", () => {
    // 16/12 à 23 h 30 UTC = 17/12 à 00 h 30 à Douala → début le 10/12 à 00 h (Douala).
    expect(retentionStart(new Date("2026-12-16T23:30:00.000Z"), 7).toISOString()).toBe(
      "2026-12-09T23:00:00.000Z",
    );
  });
});
