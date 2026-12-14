import type { AppConfig } from "../../config/app-config";
import type { RedisService } from "../../common/redis/redis.service";
import type { PlatformSettingsService } from "../../common/settings/platform-settings.service";
import type { AuditService } from "../audit/audit.service";
import type { AuthUser } from "./auth.decorators";
import { FileAccessService, isUnderPrefix, sanitizeFilename } from "./file-access.service";

/** Redis en mémoire, suffisant pour les commandes utilisées par le service. */
function fakeRedis(): RedisService {
  const store = new Map<string, string>();
  const sets = new Map<string, Set<string>>();
  const client = {
    get: async (k: string) => store.get(k) ?? null,
    set: async (k: string, v: string) => void store.set(k, v),
    del: async (...keys: string[]) => keys.forEach((k) => (store.delete(k), sets.delete(k))),
    smembers: async (k: string) => [...(sets.get(k) ?? [])],
    multi: () => {
      const ops: (() => void)[] = [];
      const chain = {
        sadd: (k: string, v: string) => (
          ops.push(() => sets.set(k, (sets.get(k) ?? new Set()).add(v))),
          chain
        ),
        expire: () => chain,
        exec: async () => ops.forEach((op) => op()),
      };
      return chain;
    },
  };
  return {
    client,
    getJson: async (k: string) => (store.has(k) ? JSON.parse(store.get(k) as string) : null),
    setJson: async (k: string, v: unknown) => void store.set(k, JSON.stringify(v)),
  } as unknown as RedisService;
}

const audit = { recordSafely: jest.fn(async () => undefined) } as unknown as AuditService;
const settings = {
  get: async (_key: string, fallback: unknown) => fallback,
  getNumber: async (_key: string, fallback: number) => fallback,
  getBoolean: async (_key: string, fallback: boolean) => fallback,
  getString: async (_key: string, fallback: string) => fallback,
  setCached: () => undefined,
} as unknown as PlatformSettingsService;
const config = { DOWNLOAD_LINK_TTL_SECONDS: 300 } as AppConfig;
const meta = { ip: "127.0.0.1", userAgent: "jest", requestId: "r1" };

const clientA: AuthUser = {
  id: "u-a",
  login: "a",
  displayName: "A",
  role: "CLIENT",
  clientId: "client-a",
  mustChangePassword: false,
};
const clientB: AuthUser = {
  id: "u-b",
  login: "b",
  displayName: "B",
  role: "CLIENT",
  clientId: "client-b",
  mustChangePassword: false,
};
const support: AuthUser = {
  id: "u-s",
  login: "s",
  displayName: "S",
  role: "SUPPORT",
  clientId: null,
  mustChangePassword: false,
};

const imageOfA = {
  clientId: "client-a",
  objectKey: "clients/a/cam-1/2026/12/04/img.jpg",
  storagePrefix: "clients/a/",
  filename: "img.jpg",
  kind: "image" as const,
  resourceId: "img-1",
};

describe("FileAccessService (IAM-08)", () => {
  let service: FileAccessService;

  beforeEach(() => {
    service = new FileAccessService(fakeRedis(), audit, settings, config);
  });

  it("filtre les requêtes d'un client sur son propre identifiant", () => {
    expect(service.clientScope(clientA)).toEqual({ clientId: "client-a" });
    expect(service.clientScope(support)).toEqual({});
  });

  it("répond « introuvable » (404) pour la ressource d'un autre client", () => {
    expect(() => service.assertClientAccess(clientB, "client-a", "Image")).toThrow(
      "Image introuvable.",
    );
    expect(() => service.assertClientAccess(clientA, "client-a")).not.toThrow();
    expect(() => service.assertClientAccess(support, "client-a")).not.toThrow();
  });

  it("émet un lien temporaire et personnel au propriétaire", async () => {
    const link = await service.issueDownloadLink(clientA, imageOfA, meta);
    expect(link.url).toMatch(/^\/api\/v1\/files\/[\w-]{32}$/);
    const token = link.url.split("/").pop() as string;
    expect(await service.resolve(clientA, token)).toMatchObject({ objectKey: imageOfA.objectKey });
    // Un lien transmis à quelqu'un d'autre ne fonctionne pas.
    expect(await service.resolve(clientB, token)).toBeNull();
    expect(await service.resolve(support, token)).toBeNull();
  });

  it("refuse d'émettre un lien pour un autre client ou hors de l'espace du client", async () => {
    await expect(service.issueDownloadLink(clientB, imageOfA, meta)).rejects.toThrow(
      "Fichier introuvable.",
    );
    await expect(
      service.issueDownloadLink(clientA, { ...imageOfA, objectKey: "clients/b/secret.jpg" }, meta),
    ).rejects.toThrow();
    await expect(
      service.issueDownloadLink(
        clientA,
        { ...imageOfA, objectKey: "clients/a/../b/secret.jpg" },
        meta,
      ),
    ).rejects.toThrow();
  });

  it("révoque tous les liens d'un client (désactivation, résiliation)", async () => {
    const link = await service.issueDownloadLink(clientA, imageOfA, meta);
    const token = link.url.split("/").pop() as string;
    expect(await service.revokeClientLinks("client-a")).toBe(1);
    expect(await service.resolve(clientA, token)).toBeNull();
  });

  it("contrôle les préfixes et nettoie les noms de fichiers", () => {
    expect(isUnderPrefix("clients/a/x.jpg", "clients/a")).toBe(true);
    expect(isUnderPrefix("clients/ab/x.jpg", "clients/a")).toBe(false);
    expect(isUnderPrefix("/clients/a/x.jpg", "clients/a/")).toBe(false);
    expect(sanitizeFilename('../../etc/"passwd"\r\n')).toBe(".._.._etc_passwd_");
  });
});
