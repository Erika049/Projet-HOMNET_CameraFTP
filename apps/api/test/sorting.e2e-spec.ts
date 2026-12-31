import type TestAgent from "supertest/lib/agent";
import {
  createTestApp,
  createUser,
  signIn,
  type TestContext,
  uid,
  uniquePhone,
} from "./support/app";

const DAY = 86_400_000;
const collator = new Intl.Collator("fr", { sensitivity: "base", numeric: true });

/** Tri des listes de la console (CDC §15.1, PH-14). La base est partagée : chaque cas est
 * restreint aux données du test (client, recherche) ou vérifie l'ordre sans supposer le contenu. */
describe("Tri des listes (e2e)", () => {
  let ctx: TestContext;
  let admin: TestAgent;
  let tag: string;
  let clientId: string;
  const cameraIds: string[] = [];

  beforeAll(async () => {
    ctx = await createTestApp();
    tag = uid();
    const a = await createUser(ctx.prisma, "ADMIN");
    admin = await signIn(ctx, a.login, a.password, a.phone);

    // Trois clients repérables par la recherche « tri-<tag> ».
    const names = ["Bravo", "alpha", "Charlie"];
    for (const [i, name] of names.entries()) {
      const login = `tri-${tag}-${i}`;
      const client = await ctx.prisma.client.create({
        data: {
          code: `CLI-T${i}${tag.toUpperCase()}`,
          login,
          name: `${name} ${tag}`,
          email: `${login}@example.cm`,
          phone: uniquePhone(),
          status: "ACTIVE",
          storagePrefix: `clients/${login}/`,
        },
      });
      if (i === 0) clientId = client.id;
    }

    // Caméras du premier client : noms, cadences et dernières images distincts.
    const cameras = [
      { name: "Grue 10", interval: 300, last: 3 },
      { name: "grue 2", interval: 60, last: null },
      { name: "Entrée", interval: 900, last: 1 },
    ];
    for (const c of cameras) {
      const camera = await ctx.prisma.camera.create({
        data: {
          clientId,
          name: c.name,
          serialNumber: `SN-${uid()}`,
          manufacturer: "HIKVISION",
          status: "ACTIVE",
          captureIntervalSeconds: c.interval,
          lastImageAt: c.last === null ? null : new Date(Date.now() - c.last * 3_600_000),
        },
      });
      cameraIds.push(camera.id);
    }

    // Dossiers journaliers : volumes et nombres d'images distincts.
    const now = Date.now();
    for (const [i, cameraId] of cameraIds.entries()) {
      const day = new Date(Math.floor((now - (i + 1) * DAY) / DAY) * DAY);
      await ctx.prisma.dayFolder.create({
        data: {
          clientId,
          cameraId,
          day,
          imageCount: [40, 10, 25][i]!,
          totalBytes: BigInt([4_000, 1_000, 2_500][i]!),
          currentUntil: new Date(day.getTime() + 8 * DAY),
          retentionEndsAt: new Date(day.getTime() + 97 * DAY),
        },
      });
    }

    // Journal d'audit du client : acteurs et actions distincts.
    for (const [i, actor] of ["Zoé", "Ange", "Marc"].entries()) {
      await ctx.prisma.auditLog.create({
        data: {
          reference: `AUD-T-${tag}-${i}`,
          actorLabel: actor,
          clientId,
          action: ["client.updated", "auth.login.success", "camera.created"][i]!,
          category: "DATA",
          occurredAt: new Date(now - (i + 1) * 60_000),
        },
      });
    }
  });

  afterAll(async () => ctx.close());

  const isSorted = (values: string[], order: "asc" | "desc") =>
    values.every(
      (v, i) => i === 0 || collator.compare(values[i - 1]!, v) * (order === "asc" ? 1 : -1) <= 0,
    );

  describe("clients", () => {
    const list = (query: Record<string, string>) =>
      admin.get("/api/v1/admin/clients").query({ search: `tri-${tag}`, ...query });

    it("trie par défaut par code, puis par nom dans les deux sens", async () => {
      const byCode = await list({}).expect(200);
      expect(byCode.body.items.map((c: { code: string }) => c.code)).toEqual([
        `CLI-T0${tag.toUpperCase()}`,
        `CLI-T1${tag.toUpperCase()}`,
        `CLI-T2${tag.toUpperCase()}`,
      ]);
      const asc = await list({ sort: "name", order: "asc" }).expect(200);
      expect(asc.body.items.map((c: { companyName: string }) => c.companyName)).toEqual([
        `alpha ${tag}`,
        `Bravo ${tag}`,
        `Charlie ${tag}`,
      ]);
      const desc = await list({ sort: "name", order: "desc" }).expect(200);
      expect(desc.body.items.map((c: { companyName: string }) => c.companyName)).toEqual([
        `Charlie ${tag}`,
        `Bravo ${tag}`,
        `alpha ${tag}`,
      ]);
    });

    it("refuse une colonne ou un sens inconnus", async () => {
      const res = await list({ sort: "password" }).expect(400);
      expect(res.body.code).toBe("VALIDATION_ERROR");
      await list({ sort: "name", order: "up" }).expect(400);
    });
  });

  describe("caméras", () => {
    const list = (query: Record<string, string>) =>
      admin.get("/api/v1/admin/cameras").query({ clientId, ...query });
    const names = (res: { body: { items: { name: string }[] } }) =>
      res.body.items.map((c) => c.name);

    it("trie par nom, fréquence et dernière image (absentes en fin)", async () => {
      expect(names(await list({ sort: "name", order: "asc" }).expect(200))).toEqual([
        "Entrée",
        // Tri naturel : 2 avant 10, sans tenir compte de la casse.
        "grue 2",
        "Grue 10",
      ]);
      expect(names(await list({ sort: "captureInterval", order: "desc" }).expect(200))).toEqual([
        "Entrée",
        "Grue 10",
        "grue 2",
      ]);
      expect(names(await list({ sort: "lastImageAt", order: "desc" }).expect(200))).toEqual([
        "Entrée",
        "Grue 10",
        "grue 2",
      ]);
      expect(names(await list({ sort: "lastImageAt", order: "asc" }).expect(200))).toEqual([
        "Grue 10",
        "Entrée",
        "grue 2",
      ]);
    });

    it("refuse un tri inconnu", async () => {
      const res = await list({ sort: "serialNumber" }).expect(400);
      expect(res.body.code).toBe("VALIDATION_ERROR");
    });
  });

  describe("archives", () => {
    it("trie les dossiers par volume et par nombre d'images", async () => {
      const list = (query: Record<string, string>) =>
        admin
          .get("/api/v1/admin/archives/folders")
          .query({ clientId, ...query })
          .expect(200);
      const bytes = await list({ sort: "totalBytes", order: "desc" });
      expect(bytes.body.items.map((f: { imageCount: number }) => f.imageCount)).toEqual([
        40, 25, 10,
      ]);
      const images = await list({ sort: "imageCount", order: "asc" });
      expect(images.body.items.map((f: { imageCount: number }) => f.imageCount)).toEqual([
        10, 25, 40,
      ]);
    });
  });

  describe("journal d'audit", () => {
    const list = (query: Record<string, string>) =>
      admin
        .get("/api/v1/admin/audit")
        .query({ clientId, ...query })
        .expect(200);
    const actors = (res: { body: { items: { actorLabel: string }[] } }) =>
      res.body.items.map((e) => e.actorLabel);

    it("trie par date (récentes d'abord par défaut) et par utilisateur", async () => {
      expect(actors(await list({}))).toEqual(["Zoé", "Ange", "Marc"]);
      expect(actors(await list({ sort: "occurredAt", order: "asc" }))).toEqual([
        "Marc",
        "Ange",
        "Zoé",
      ]);
      expect(actors(await list({ sort: "actor", order: "asc" }))).toEqual(["Ange", "Marc", "Zoé"]);
    });

    it("applique le même ordre à l'export CSV", async () => {
      const res = await admin
        .get("/api/v1/admin/audit/export.csv")
        .query({ clientId, sort: "actor", order: "desc" })
        .expect(200);
      const text = res.text;
      expect(text.indexOf("Zoé")).toBeLessThan(text.indexOf("Marc"));
      expect(text.indexOf("Marc")).toBeLessThan(text.indexOf("Ange"));
    });
  });

  describe("demandes", () => {
    beforeAll(async () => {
      // Assez de demandes pour plusieurs pages, sur deux tables (exports et protections).
      for (let i = 0; i < 4; i += 1) {
        await ctx.prisma.exportRequest.create({
          data: {
            clientId,
            cameraId: cameraIds[i % 3]!,
            periodStart: new Date(Date.now() - (i + 2) * DAY),
            periodEnd: new Date(Date.now() - (i + 1) * DAY),
            status: "REJECTED",
          },
        });
        await ctx.prisma.evidenceProtection.create({
          data: {
            clientId,
            cameraId: cameraIds[i % 3]!,
            periodStart: new Date(Date.now() - (i + 3) * DAY),
            periodEnd: new Date(Date.now() - (i + 2) * DAY),
            reason: "Test du tri",
            status: "REJECTED",
          },
        });
      }
    });

    it("pagine la fusion des deux tables sans trou ni doublon, quel que soit le tri", async () => {
      for (const [sort, order] of [
        ["receivedAt", "desc"],
        ["period", "asc"],
        ["client", "asc"],
        ["kind", "desc"],
      ] as const) {
        const all = await admin
          .get("/api/v1/admin/requests")
          .query({ tab: "history", sort, order, page: 1, limit: 100 })
          .expect(200);
        const expected = all.body.items.map((d: { id: string }) => d.id);
        const pages: string[] = [];
        for (let page = 1; page <= 4; page += 1) {
          const res = await admin
            .get("/api/v1/admin/requests")
            .query({ tab: "history", sort, order, page, limit: 2 })
            .expect(200);
          pages.push(...res.body.items.map((d: { id: string }) => d.id));
        }
        expect(pages).toEqual(expected.slice(0, 8));
      }
    });

    it("trie par période dans le sens demandé", async () => {
      const res = await admin
        .get("/api/v1/admin/requests")
        .query({ tab: "history", sort: "period", order: "desc", limit: 100 })
        .expect(200);
      const starts: string[] = res.body.items.map((d: { periodStart: string }) => d.periodStart);
      expect(starts).toEqual([...starts].sort().reverse());
    });
  });

  describe("supervision", () => {
    it("trie l'historique des interruptions sur chaque colonne", async () => {
      for (const sort of ["camera", "startedAt", "endedAt", "duration", "missedImages", "status"]) {
        for (const order of ["asc", "desc"]) {
          await admin
            .get("/api/v1/admin/supervision/interruptions")
            .query({ period: "90d", sort, order })
            .expect(200);
        }
      }
      const byCamera = await admin
        .get("/api/v1/admin/supervision/interruptions")
        .query({ period: "90d", sort: "camera", order: "asc", limit: 50 })
        .expect(200);
      expect(
        isSorted(
          byCamera.body.items.map((i: { cameraName: string }) => i.cameraName),
          "asc",
        ),
      ).toBe(true);
      await admin
        .get("/api/v1/admin/supervision/interruptions")
        .query({ sort: "clientId" })
        .expect(400);
    });

    it("trie le journal des incidents par date dans les deux sens", async () => {
      for (const order of ["asc", "desc"] as const) {
        const res = await admin
          .get("/api/v1/admin/supervision/incidents")
          .query({ period: "90d", order, limit: 50 })
          .expect(200);
        const dates: string[] = res.body.items.map((i: { occurredAt: string }) => i.occurredAt);
        const sorted = [...dates].sort();
        expect(dates).toEqual(order === "asc" ? sorted : sorted.reverse());
      }
    });
  });
});
