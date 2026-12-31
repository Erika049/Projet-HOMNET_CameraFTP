import { entryName, manifestCsv, slug } from "./export-generation.service";

describe("archive d'export : nommage et manifeste", () => {
  it("nomme les entrées par caméra et jour, en heure de Douala", () => {
    // 23 h 30 UTC = 00 h 30 le lendemain à Douala (UTC+1).
    expect(
      entryName({
        id: 42n,
        cameraName: "Entrée — Dépôt n°2",
        capturedAt: new Date("2026-12-30T23:30:05Z"),
        format: "JPEG",
      }),
    ).toBe("entree-depot-n-2/2026-12-31/2026-12-31_00-30-05-42.jpeg");
  });

  it("donne un nom de dossier même à une caméra sans caractère utilisable", () => {
    expect(slug("***")).toBe("camera");
  });

  it("produit un CSV « ; » avec BOM et échappe les cellules sensibles", () => {
    const csv = manifestCsv([
      {
        file: "a/b.jpeg",
        camera: 'Quai "Nord"; portail',
        capturedAt: "2026-12-31T08:00:00.000Z",
        receivedAt: "2026-12-31T08:00:02.000Z",
        format: "JPEG",
        width: 1920,
        height: 1080,
        sizeBytes: 1234,
        sha256: "ab".repeat(32),
        compressed: true,
      },
    ]);
    expect(csv.startsWith("\uFEFFfichier;camera;capture;reception;")).toBe(true);
    const line = csv.split("\r\n")[1];
    expect(line).toBe(
      `a/b.jpeg;"Quai ""Nord""; portail";2026-12-31T08:00:00.000Z;2026-12-31T08:00:02.000Z;JPEG;1920;1080;1234;${"ab".repeat(32)};oui`,
    );
  });
});
