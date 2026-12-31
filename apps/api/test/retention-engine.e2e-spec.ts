import type { RetentionStage } from "@prisma/client";
import { RetentionEngineService } from "../src/modules/retention/retention-engine.service";
import { createTestApp, type TestContext, uid, uniquePhone } from "./support/app";

const DAY = 86_400_000;
const DOUALA = 3_600_000;
/** Instant du test : 10 h à Douala le 31 décembre 2026. */
const NOW = new Date("2026-12-31T09:00:00.000Z");
const TODAY = new Date("2026-12-31T00:00:00.000Z");

/** Date DATE du dossier reçu il y a `age` jours (J`age` aujourd'hui). */
const dayAgo = (age: number) => new Date(TODAY.getTime() - age * DAY);
/** Fin de J97, comme l'ingestion la fixe. */
const endOfJ97 = (day: Date) => new Date(day.getTime() - DOUALA + 98 * DAY);

/**
 * Moteur de conservation (CON-01, PH-35) sur base réelle : étapes selon l'offre du client,
 * entrée dans la grâce, montée en gamme, journal d'audit, idempotence.
 */
describe("Moteur de conservation (e2e)", () => {
  let ctx: TestContext;
  let engine: RetentionEngineService;

  async function client(name: string, plan?: { extendedRetentionDays: number }) {
    const login = `conserv-${uid()}`;
    const created = await ctx.prisma.client.create({
      data: {
        code: `CLI-${uid().toUpperCase()}`,
        login,
        name,
        email: `${login}@example.cm`,
        phone: uniquePhone(),
        status: "ACTIVE",
        storagePrefix: `clients/${login}/`,
      },
    });
    if (plan) {
      const offer = await ctx.prisma.plan.create({
        data: {
          code: `E2E-C-${uid().toUpperCase()}`,
          name: `Offre ${name}`,
          retentionDays: 7,
          extendedRetentionDays: plan.extendedRetentionDays,
          supportChannels: ["EMAIL"],
        },
      });
      await ctx.prisma.subscription.create({
        data: {
          clientId: created.id,
          planId: offer.id,
          status: "ACTIVE",
          startsAt: new Date(NOW.getTime() - 200 * DAY),
        },
      });
    }
    const camera = await ctx.prisma.camera.create({
      data: {
        clientId: created.id,
        name: `Caméra ${name}`,
        serialNumber: `SN-${uid()}`,
        manufacturer: "HIKVISION",
        status: "ACTIVE",
      },
    });
    return { clientId: created.id, cameraId: camera.id };
  }

  /** Dossier tel que l'ingestion le crée (étape CURRENT, échéances de l'offre standard). */
  function folder(owner: { clientId: string; cameraId: string }, age: number) {
    const day = dayAgo(age);
    return ctx.prisma.dayFolder.create({
      data: {
        clientId: owner.clientId,
        cameraId: owner.cameraId,
        day,
        currentUntil: new Date(day.getTime() - DOUALA + 8 * DAY),
        retentionEndsAt: endOfJ97(day),
      },
    });
  }

  const stageOf = async (id: string): Promise<RetentionStage> =>
    (await ctx.prisma.dayFolder.findUniqueOrThrow({ where: { id } })).retentionStage;

  beforeAll(async () => {
    ctx = await createTestApp();
    engine = ctx.app.get(RetentionEngineService);
  });

  afterAll(async () => {
    await ctx.close();
  });

  it("offre standard : J7 courant, J8 fin de conservation, J68 en grâce jusqu'à J97", async () => {
    const owner = await client("Standard");
    const j7 = await folder(owner, 7);
    const j8 = await folder(owner, 8);
    const j67 = await folder(owner, 67);
    const j68 = await folder(owner, 68);

    const result = await engine.run(NOW, { clientIds: [owner.clientId] });

    expect(result.failedClients).toBe(0);
    expect(await stageOf(j7.id)).toBe("CURRENT");
    expect(await stageOf(j8.id)).toBe("END_OF_RETENTION");
    expect(await stageOf(j67.id)).toBe("END_OF_RETENTION");
    const graced = await ctx.prisma.dayFolder.findUniqueOrThrow({ where: { id: j68.id } });
    expect(graced.retentionStage).toBe("GRACE");
    expect(graced.graceEndsAt?.toISOString()).toBe(j68.retentionEndsAt.toISOString());
    expect(graced.extendedUntil).toBeNull();

    const audits = await ctx.prisma.auditLog.findMany({
      where: { action: "retention.stage_changed", clientId: owner.clientId },
    });
    const byTransition = Object.fromEntries(
      audits.map((a) => {
        const m = a.details as { from: string; to: string; folders: number };
        return [`${m.from}>${m.to}`, m.folders];
      }),
    );
    expect(byTransition).toEqual({ "CURRENT>END_OF_RETENTION": 2, "CURRENT>GRACE": 1 });
  });

  it("offre Premium : J8–J37 étendu, J38 fin de conservation", async () => {
    const owner = await client("Premium", { extendedRetentionDays: 30 });
    const j8 = await folder(owner, 8);
    const j37 = await folder(owner, 37);
    const j38 = await folder(owner, 38);

    await engine.run(NOW, { clientIds: [owner.clientId] });

    expect(await stageOf(j8.id)).toBe("EXTENDED");
    expect(await stageOf(j37.id)).toBe("EXTENDED");
    expect(await stageOf(j38.id)).toBe("END_OF_RETENTION");
    const extended = await ctx.prisma.dayFolder.findUniqueOrThrow({ where: { id: j8.id } });
    expect(extended.extendedUntil?.toISOString()).toBe(
      new Date(dayAgo(8).getTime() - DOUALA + 38 * DAY).toISOString(),
    );
  });

  it("montée en gamme : un dossier sorti de l'accès courant revient en conservation étendue", async () => {
    const owner = await client("Évolution");
    const j10 = await folder(owner, 10);
    await engine.run(NOW, { clientIds: [owner.clientId] });
    expect(await stageOf(j10.id)).toBe("END_OF_RETENTION");

    const premium = await ctx.prisma.plan.create({
      data: {
        code: `E2E-P-${uid().toUpperCase()}`,
        name: "Premium e2e",
        retentionDays: 7,
        extendedRetentionDays: 30,
        supportChannels: ["EMAIL"],
      },
    });
    await ctx.prisma.subscription.create({
      data: { clientId: owner.clientId, planId: premium.id, status: "ACTIVE", startsAt: NOW },
    });
    await engine.run(NOW, { clientIds: [owner.clientId] });
    expect(await stageOf(j10.id)).toBe("EXTENDED");
  });

  it("archive automatiquement à la sortie de l'accès client, sans toucher aux dossiers masqués", async () => {
    // Réglage par défaut inséré par migration : archivage « à la sortie de l'accès client ».
    const owner = await client("Archivage");
    const visible = await folder(owner, 9);
    const hidden = await folder(owner, 10);
    await ctx.prisma.dayFolder.update({ where: { id: hidden.id }, data: { visibility: "HIDDEN" } });
    const current = await folder(owner, 2);

    await engine.run(NOW, { clientIds: [owner.clientId] });

    const reload = (id: string) => ctx.prisma.dayFolder.findUniqueOrThrow({ where: { id } });
    expect((await reload(visible.id)).visibility).toBe("ARCHIVED");
    expect((await reload(hidden.id)).visibility).toBe("HIDDEN");
    expect((await reload(current.id)).visibility).toBe("VISIBLE");
    const audit = await ctx.prisma.auditLog.findFirstOrThrow({
      where: { action: "retention.stage_changed", clientId: owner.clientId },
    });
    expect(audit.details).toMatchObject({ to: "END_OF_RETENTION", folders: 2, archived: 1 });
  });

  it("idempotent, et ne touche ni aux dossiers en grâce ni aux dossiers supprimés", async () => {
    const owner = await client("Stable");
    const j20 = await folder(owner, 20);
    const deleted = await folder(owner, 20 + 1);
    await ctx.prisma.dayFolder.update({
      where: { id: deleted.id },
      data: { retentionStage: "DELETED", deletedAt: NOW },
    });
    const graceDay = dayAgo(70);
    const inGrace = await ctx.prisma.dayFolder.create({
      data: {
        clientId: owner.clientId,
        cameraId: owner.cameraId,
        day: graceDay,
        retentionStage: "GRACE",
        currentUntil: new Date(graceDay.getTime() - DOUALA + 8 * DAY),
        retentionEndsAt: endOfJ97(graceDay),
        graceEndsAt: endOfJ97(graceDay),
      },
    });

    await engine.run(NOW, { clientIds: [owner.clientId] });
    const before = await ctx.prisma.auditLog.count({
      where: { action: "retention.stage_changed", clientId: owner.clientId },
    });
    await engine.run(NOW, { clientIds: [owner.clientId] });
    const after = await ctx.prisma.auditLog.count({
      where: { action: "retention.stage_changed", clientId: owner.clientId },
    });

    expect(before).toBe(1);
    expect(after).toBe(before);
    expect(await stageOf(j20.id)).toBe("END_OF_RETENTION");
    expect(await stageOf(deleted.id)).toBe("DELETED");
    const grace = await ctx.prisma.dayFolder.findUniqueOrThrow({ where: { id: inGrace.id } });
    expect(grace.updatedAt.getTime()).toBe(inGrace.updatedAt.getTime());
  });
});
