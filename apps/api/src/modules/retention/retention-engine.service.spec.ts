import {
  autoArchiveFrom,
  folderSchedule,
  reachesArchiveStage,
  STANDARD_RETENTION,
  stageAt,
  type RetentionPlan,
} from "./retention-engine.service";

const PREMIUM: RetentionPlan = { retentionDays: 7, extendedRetentionDays: 30 };
/** Dossier du 1er décembre 2026 (J0), colonne DATE. */
const DAY = new Date("2026-12-01T00:00:00.000Z");
/** Fin de J97 à Douala, telle que l'ingestion la fixe à la création du dossier. */
const RETENTION_ENDS = new Date("2027-03-08T23:00:00.000Z");
/** Minuit à Douala au début du jour J`n` du dossier. */
const startOfJ = (n: number) => new Date(DAY.getTime() - 3_600_000 + n * 86_400_000);

describe("folderSchedule (échéances d'un dossier, §10.2, PC-1)", () => {
  it("offre standard : accès courant jusqu'à la fin de J7, grâce sur les 30 derniers jours", () => {
    const s = folderSchedule(DAY, STANDARD_RETENTION, RETENTION_ENDS, 30);
    expect(s.currentUntil.toISOString()).toBe("2026-12-08T23:00:00.000Z");
    expect(s.extendedUntil).toBeNull();
    expect(s.graceStartsAt.toISOString()).toBe("2027-02-06T23:00:00.000Z");
    expect(s.graceStartsAt).toEqual(startOfJ(68));
  });

  it("offre Premium : conservation étendue jusqu'à la fin de J37", () => {
    const s = folderSchedule(DAY, PREMIUM, RETENTION_ENDS, 30);
    expect(s.currentUntil).toEqual(startOfJ(8));
    expect(s.extendedUntil).toEqual(startOfJ(38));
    expect(s.graceStartsAt).toEqual(startOfJ(68));
  });

  it("la grâce ne commence jamais avant la fin de l'accès du client", () => {
    const long: RetentionPlan = { retentionDays: 7, extendedRetentionDays: 80 };
    const s = folderSchedule(DAY, long, RETENTION_ENDS, 30);
    expect(s.graceStartsAt).toEqual(s.extendedUntil);
  });
});

describe("stageAt (étape d'un dossier)", () => {
  const standard = folderSchedule(DAY, STANDARD_RETENTION, RETENTION_ENDS, 30);
  const premium = folderSchedule(DAY, PREMIUM, RETENTION_ENDS, 30);
  const just = (at: Date) => new Date(at.getTime() - 1);

  it("standard : J0–J7 courant, J8–J67 fin de conservation, J68 et après grâce", () => {
    expect(stageAt(standard, startOfJ(0))).toBe("CURRENT");
    expect(stageAt(standard, just(startOfJ(8)))).toBe("CURRENT");
    expect(stageAt(standard, startOfJ(8))).toBe("END_OF_RETENTION");
    expect(stageAt(standard, just(startOfJ(68)))).toBe("END_OF_RETENTION");
    expect(stageAt(standard, startOfJ(68))).toBe("GRACE");
    expect(stageAt(standard, startOfJ(120))).toBe("GRACE");
  });

  it("Premium : J8–J37 étendu, J38–J67 fin de conservation, puis grâce", () => {
    expect(stageAt(premium, just(startOfJ(8)))).toBe("CURRENT");
    expect(stageAt(premium, startOfJ(8))).toBe("EXTENDED");
    expect(stageAt(premium, just(startOfJ(38)))).toBe("EXTENDED");
    expect(stageAt(premium, startOfJ(38))).toBe("END_OF_RETENTION");
    expect(stageAt(premium, startOfJ(68))).toBe("GRACE");
  });
});

describe("archivage automatique (Paramètres → Conservation)", () => {
  it("étape d'archivage selon le mode", () => {
    expect(autoArchiveFrom("end_of_retention")).toBe("END_OF_RETENTION");
    expect(autoArchiveFrom("grace_end")).toBe("GRACE");
    expect(autoArchiveFrom("never")).toBeNull();
  });

  it("archive en atteignant ou en dépassant l'étape, jamais en revenant en arrière", () => {
    expect(reachesArchiveStage("CURRENT", "END_OF_RETENTION", "END_OF_RETENTION")).toBe(true);
    expect(reachesArchiveStage("EXTENDED", "GRACE", "END_OF_RETENTION")).toBe(true);
    expect(reachesArchiveStage("CURRENT", "EXTENDED", "END_OF_RETENTION")).toBe(false);
    expect(reachesArchiveStage("CURRENT", "END_OF_RETENTION", "GRACE")).toBe(false);
    expect(reachesArchiveStage("END_OF_RETENTION", "GRACE", "GRACE")).toBe(true);
    expect(reachesArchiveStage("END_OF_RETENTION", "EXTENDED", "END_OF_RETENTION")).toBe(false);
    expect(reachesArchiveStage("CURRENT", "GRACE", null)).toBe(false);
  });
});
