import { estimateMissedImages } from "@camera-ftp/shared";

/** Estimation des images manquées d'une interruption (CAM-12, §15.4). */
describe("estimateMissedImages", () => {
  const start = new Date("2026-12-17T08:00:00.000Z");
  const at = (seconds: number) => new Date(start.getTime() + seconds * 1_000);

  it("reprise par une image : l'image de reprise n'est pas comptée comme manquée", () => {
    // Dernière image à 08:00, reprise à 08:11, 1 image par minute : 10 images manquées.
    expect(
      estimateMissedImages({
        startedAt: start,
        endedAt: at(11 * 60),
        endedByImage: true,
        captureIntervalSeconds: 60,
      }),
    ).toBe(10);
  });

  it("absorbe l'écart de quelques secondes entre deux envois", () => {
    const estimate = (seconds: number) =>
      estimateMissedImages({
        startedAt: start,
        endedAt: at(seconds),
        endedByImage: true,
        captureIntervalSeconds: 60,
      });
    expect(estimate(62)).toBe(0);
    expect(estimate(11 * 60 - 4)).toBe(10);
    expect(estimate(11 * 60 + 4)).toBe(10);
  });

  it("en cours ou close par une suspension : seules les captures échues sont comptées", () => {
    expect(
      estimateMissedImages({
        startedAt: start,
        endedAt: at(10 * 60 + 59),
        endedByImage: false,
        captureIntervalSeconds: 60,
      }),
    ).toBe(10);
  });

  it("jamais négative, même avec une fréquence invalide", () => {
    expect(
      estimateMissedImages({
        startedAt: start,
        endedAt: at(30),
        endedByImage: true,
        captureIntervalSeconds: 60,
      }),
    ).toBe(0);
    expect(
      estimateMissedImages({
        startedAt: start,
        endedAt: at(5),
        endedByImage: false,
        captureIntervalSeconds: 0,
      }),
    ).toBe(5);
  });
});
