import { Injectable } from "@nestjs/common";
import { hasPermission, type Permission } from "@camera-ftp/shared";
import type {
  ClientStorageSummary,
  GlobalSearchResults,
} from "@camera-ftp/shared";
import { notFound } from "../../common/errors";
import { PrismaService } from "../../database/prisma.service";
import type { AuthUser } from "../identity/auth.decorators";

const MIN_QUERY_LENGTH = 2;
const GROUP_LIMIT = 6;

const EMPTY: GlobalSearchResults = {
  clients: [],
  cameras: [],
  folders: [],
  requests: [],
  videos: [],
};

/**
 * Recherche globale de la console (ADM-03, §15.2) : clients, caméras, dossiers,
 * demandes et vidéos retrouvés par nom, série, référence ou période.
 * Chaque groupe n'est interrogé que si le rôle détient la permission de
 * l'écran correspondant — un utilisateur ne voit que ce à quoi il a accès.
 */
@Injectable()
export class AdminSearchService {
  constructor(private readonly prisma: PrismaService) {}

  async search(user: AuthUser, rawQuery: string): Promise<GlobalSearchResults> {
    const results: GlobalSearchResults = { ...EMPTY };
    const q = rawQuery.trim();
    if (q.length < MIN_QUERY_LENGTH) return results;

    const allowed = (permission: Permission) => hasPermission(user.role, permission);
    const jobs: Promise<void>[] = [];

    if (allowed("clients.read")) {
      jobs.push(
        this.searchClients(q).then((rows) => {
          results.clients = rows;
        }),
      );
    }
    if (allowed("cameras.read")) {
      jobs.push(
        this.searchCameras(q).then((rows) => {
          results.cameras = rows;
        }),
        this.searchVideos(q).then((rows) => {
          results.videos = rows;
        }),
      );
    }
    if (allowed("archives.manage")) {
      jobs.push(
        this.searchFolders(q).then((rows) => {
          results.folders = rows;
        }),
      );
    }
    if (allowed("exports.validate")) {
      jobs.push(
        this.searchRequests(q).then((rows) => {
          results.requests = rows;
        }),
      );
    }

    await Promise.all(jobs);
    return results;
  }

  /** Volumes conservés d'un client : dossiers, images et taille totale (§11.3). */
  async clientStorage(clientId: string): Promise<ClientStorageSummary> {
    const client = await this.prisma.client.findUnique({
      where: { id: clientId },
      select: { id: true },
    });
    if (!client) throw notFound("CLIENT_NOT_FOUND", "Client introuvable.");

    const folders = await this.prisma.dayFolder.findMany({
      where: { clientId, deletedAt: null },
      select: { imageCount: true, totalBytes: true },
    });
    return {
      storageBytes: folders.reduce((sum, f) => sum + Number(f.totalBytes), 0),
      imageCount: folders.reduce((sum, f) => sum + f.imageCount, 0),
      folderCount: folders.length,
    };
  }

  private async searchClients(q: string) {
    const contains = { contains: q, mode: "insensitive" as const };
    const rows = await this.prisma.client.findMany({
      where: {
        OR: [
          { name: contains },
          { code: contains },
          { login: contains },
          { contactName: contains },
          { email: contains },
          { phone: contains },
        ],
      },
      select: {
        id: true,
        code: true,
        name: true,
        contactName: true,
        email: true,
        phone: true,
        login: true,
        status: true,
      },
      orderBy: { name: "asc" },
      take: GROUP_LIMIT,
    });
    return rows.map((c) => ({
      id: c.id,
      code: c.code,
      companyName: c.name,
      contactName: c.contactName,
      email: c.email,
      phone: c.phone,
      login: c.login,
      status: c.status,
    }));
  }

  private async searchCameras(q: string) {
    const contains = { contains: q, mode: "insensitive" as const };
    const rows = await this.prisma.camera.findMany({
      where: {
        OR: [{ name: contains }, { serialNumber: contains }, { location: contains }],
      },
      select: {
        id: true,
        name: true,
        serialNumber: true,
        status: true,
        lastImageAt: true,
        client: { select: { name: true } },
      },
      orderBy: { name: "asc" },
      take: GROUP_LIMIT,
    });
    return rows.map((c) => ({
      id: c.id,
      name: c.name,
      serialNumber: c.serialNumber,
      clientName: c.client?.name ?? null,
      status: c.status,
      lastImageAt: c.lastImageAt?.toISOString() ?? null,
    }));
  }

  private async searchFolders(q: string) {
    const contains = { contains: q, mode: "insensitive" as const };
    const rows = await this.prisma.dayFolder.findMany({
      where: {
        deletedAt: null,
        OR: [
          { camera: { name: contains } },
          { camera: { serialNumber: contains } },
          { client: { name: contains } },
          { client: { code: contains } },
        ],
      },
      select: {
        id: true,
        day: true,
        imageCount: true,
        totalBytes: true,
        client: { select: { name: true } },
        camera: { select: { name: true } },
      },
      orderBy: { day: "desc" },
      take: GROUP_LIMIT,
    });
    return rows.map((f) => ({
      id: f.id,
      clientName: f.client?.name ?? null,
      cameraName: f.camera?.name ?? null,
      day: f.day.toISOString().slice(0, 10),
      imageCount: f.imageCount,
      totalBytes: Number(f.totalBytes),
    }));
  }

  private async searchRequests(q: string) {
    const contains = { contains: q, mode: "insensitive" as const };
    const scope = {
      OR: [
        { client: { name: contains } },
        { client: { code: contains } },
        { camera: { name: contains } },
        { camera: { serialNumber: contains } },
      ],
    };
    const select = {
      id: true,
      status: true,
      periodStart: true,
      periodEnd: true,
      createdAt: true,
      client: { select: { name: true } },
      camera: { select: { name: true } },
    } as const;

    const [exports, evidences] = await Promise.all([
      this.prisma.exportRequest.findMany({
        where: scope,
        select,
        orderBy: { createdAt: "desc" },
        take: GROUP_LIMIT,
      }),
      this.prisma.evidenceProtection.findMany({
        where: {
          OR: [
            { client: { name: contains } },
            { client: { code: contains } },
            { camera: { name: contains } },
            { camera: { serialNumber: contains } },
            { incidentReference: contains },
          ],
        },
        select,
        orderBy: { createdAt: "desc" },
        take: GROUP_LIMIT,
      }),
    ]);

    return [
      ...exports.map((e) => ({
        id: e.id,
        kind: "EXPORT" as const,
        clientName: e.client?.name ?? null,
        cameraName: e.camera?.name ?? null,
        status: e.status,
        periodStart: e.periodStart.toISOString(),
        periodEnd: e.periodEnd.toISOString(),
        createdAt: e.createdAt,
      })),
      ...evidences.map((e) => ({
        id: e.id,
        kind: "EVIDENCE" as const,
        clientName: e.client?.name ?? null,
        cameraName: e.camera?.name ?? null,
        status: e.status,
        periodStart: e.periodStart.toISOString(),
        periodEnd: e.periodEnd.toISOString(),
        createdAt: e.createdAt,
      })),
    ]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, GROUP_LIMIT)
      .map(({ createdAt: _createdAt, ...item }) => item);
  }

  private async searchVideos(q: string) {
    const contains = { contains: q, mode: "insensitive" as const };
    const rows = await this.prisma.timelapseVideo.findMany({
      where: {
        deletedAt: null,
        OR: [
          { name: contains },
          { camera: { name: contains } },
          { camera: { serialNumber: contains } },
          { client: { name: contains } },
          { client: { code: contains } },
        ],
      },
      select: {
        id: true,
        name: true,
        status: true,
        periodStart: true,
        periodEnd: true,
        client: { select: { id: true, name: true } },
        camera: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: GROUP_LIMIT,
    });
    return rows.map((v) => ({
      id: v.id,
      name: v.name,
      clientName: v.client?.name ?? null,
      clientId: v.client?.id ?? null,
      cameraName: v.camera?.name ?? null,
      status: v.status,
      periodStart: v.periodStart.toISOString(),
      periodEnd: v.periodEnd.toISOString(),
    }));
  }
}
