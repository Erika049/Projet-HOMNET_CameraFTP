import type { PlatformSettingsService } from "../../common/settings/platform-settings.service";
import type { PrismaService } from "../../database/prisma.service";
import type { AuditService } from "../audit/audit.service";
import { RetentionEngineService } from "./retention-engine.service";

const DAY = 86_400_000;
const NOW = new Date("2026-06-15T12:00:00.000Z");

function folder(overrides: Record<string, unknown> = {}) {
  const j0 = Date.UTC(2026, 0, 1); // J0 = 1er janvier
  return {
    id: "folder-1",
    clientId: "client-1",
    cameraId: "camera-1",
    day: new Date(j0),
    visibility: "VISIBLE",
    retentionStage: "CURRENT",
    currentUntil: new Date(j0 + 7 * DAY),
    extendedUntil: null,
    retentionEndsAt: new Date(j0 + 97 * DAY),
    graceEndsAt: new Date(j0 + 104 * DAY),
    deletedAt: null,
    ...overrides,
  };
}

function harness(folders: ReturnType<typeof folder>[], opts: {
  exports?: unknown[];
  evidence?: unknown[];
  plan?: { retentionDays: number; extendedRetentionDays: number } | null;
  graceDays?: number;
} = {}) {
  const updates: { id: string; data: Record<string, unknown> }[] = [];
  const audits: { action: string; metadata?: Record<string, unknown> }[] = [];

  const prisma = {
    dayFolder: {
      findMany: jest.fn(async () => folders),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        updates.push({ id: where.id, data });
        return { ...folders.find((f) => f.id === where.id), ...data };
      }),
    },
    subscription: {
      findFirst: jest.fn(async () =>
        opts.plan ? { plan: opts.plan } : null,
      ),
    },
    exportRequest: { findFirst: jest.fn(async () => opts.exports?.[0] ?? null) },
    evidenceProtection: { findFirst: jest.fn(async () => opts.evidence?.[0] ?? null) },
  } as unknown as PrismaService;

  const audit = {
    record: jest.fn(async (input: { action: string; metadata?: Record<string, unknown> }) => {
      audits.push(input);
    }),
  } as unknown as AuditService;

  const settings = {
    getNumber: jest.fn(async (_k: string, fb: number) => opts.graceDays ?? fb),
    getString: jest.fn(async (_k: string, fb: string) => fb),
    getBoolean: jest.fn(async (_k: string, fb: boolean) => fb),
  } as unknown as PlatformSettingsService;

  return {
    engine: new RetentionEngineService(prisma, audit, settings),
    updates,
    audits,
  };
}

describe("RetentionEngineService", () => {
  it("fait transiter CURRENT → EXTENDED quand extendedUntil est atteint", async () => {
    // J0 + 10 jours : après J7, dans la fenêtre Premium J8-J37
    const f = folder({ extendedUntil: new Date(Date.UTC(2026, 0, 1) + 37 * DAY) });
    const { engine, updates } = harness([f]);
    const summary = await engine.runOnce(new Date(Date.UTC(2026, 0, 11)));
    expect(updates[0]!.data.retentionStage).toBe("EXTENDED");
    expect(summary.transitioned).toBe(1);
  });

  it("passe en END_OF_RETENTION après extendedUntil et archive automatiquement", async () => {
    const f = folder({
      extendedUntil: new Date(Date.UTC(2026, 0, 1) + 37 * DAY),
      retentionStage: "EXTENDED",
    });
    const { engine, updates, audits } = harness([f]);
    await engine.runOnce(new Date(Date.UTC(2026, 1, 20))); // ~J50
    expect(updates[0]!.data.retentionStage).toBe("END_OF_RETENTION");
    expect(updates[0]!.data.visibility).toBe("ARCHIVED"); // retention.auto_archive
    expect(audits[0]!.action).toBe("retention.stage.end_of_retention");
  });

  it("passe en GRACE après retentionEndsAt puis DELETED après graceEndsAt", async () => {
    const f = folder({
      retentionStage: "END_OF_RETENTION",
      extendedUntil: new Date(Date.UTC(2026, 0, 1) + 37 * DAY),
    });
    const { engine, updates } = harness([f]);
    // J100 : dans la grâce (J97-J104)
    await engine.runOnce(new Date(Date.UTC(2026, 0, 1) + 100 * DAY));
    expect(updates[0]!.data.retentionStage).toBe("GRACE");
    expect(updates[0]!.data.deletedAt).toBeUndefined();

    // J110 : grâce dépassée → suppression logique
    const second = harness([folder({ retentionStage: "GRACE" })]);
    const summary = await second.engine.runOnce(new Date(Date.UTC(2026, 0, 1) + 110 * DAY));
    expect(second.updates[0]!.data.retentionStage).toBe("DELETED");
    expect(second.updates[0]!.data.deletedAt).toBeInstanceOf(Date);
    expect(summary.deleted).toBe(1);
  });

  it("suspend la suppression si un export est en cours", async () => {
    const f = folder({ retentionStage: "GRACE" });
    const { engine, updates, audits } = harness([f], {
      exports: [{ id: "exp-1", status: "PROCESSING", downloadUntil: null }],
    });
    const summary = await engine.runOnce(new Date(Date.UTC(2026, 0, 1) + 110 * DAY));
    expect(summary.deleteBlocked).toBe(1);
    expect(audits.some((a) => a.action === "retention.delete_blocked")).toBe(true);
    // aucune suppression
    expect(updates.every((u) => u.data.retentionStage !== "DELETED")).toBe(true);
  });

  it("un export READY expiré ne bloque pas la suppression", async () => {
    const f = folder({ retentionStage: "GRACE" });
    const { engine, updates } = harness([f], {
      exports: [{ id: "exp-1", status: "READY", downloadUntil: new Date("2026-01-01") }],
    });
    const summary = await engine.runOnce(new Date(Date.UTC(2026, 0, 1) + 110 * DAY));
    expect(summary.deleted).toBe(1);
    expect(updates[0]!.data.retentionStage).toBe("DELETED");
  });

  it("suspend la suppression si une protection de preuves est active", async () => {
    const f = folder({ retentionStage: "GRACE" });
    const { engine, updates, audits } = harness([f], {
      evidence: [{ id: "ev-1" }],
    });
    const summary = await engine.runOnce(new Date(Date.UTC(2026, 0, 1) + 110 * DAY));
    expect(summary.deleteBlocked).toBe(1);
    expect(audits[0]!.metadata?.reason).toContain("evidence_protection");
    expect(updates.every((u) => u.data.retentionStage !== "DELETED")).toBe(true);
  });

  it("complète extendedUntil depuis l'offre Premium du client", async () => {
    const f = folder({ extendedUntil: null });
    const { engine, updates } = harness([f], {
      plan: { retentionDays: 7, extendedRetentionDays: 30 },
    });
    await engine.runOnce(NOW);
    const sync = updates.find((u) => u.data.extendedUntil);
    expect(sync).toBeDefined();
    expect((sync!.data.extendedUntil as Date).getTime()).toBe(
      Date.UTC(2026, 0, 1) + 37 * DAY,
    );
  });

  it("ne touche à rien quand le stade est déjà correct", async () => {
    const f = folder({ retentionStage: "CURRENT" });
    const { engine, updates, audits } = harness([f]);
    const summary = await engine.runOnce(new Date(Date.UTC(2026, 0, 3))); // J2
    expect(summary.scanned).toBe(1);
    expect(updates).toHaveLength(0);
    expect(audits).toHaveLength(0);
  });
});
