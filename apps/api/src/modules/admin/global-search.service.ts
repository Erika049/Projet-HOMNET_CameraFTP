import { Injectable } from "@nestjs/common";
import type { EvidenceStatus, ExportStatus } from "@prisma/client";
import {
  GLOBAL_SEARCH_LIMIT,
  type GlobalSearchRequest,
  type GlobalSearchResult,
  hasPermission,
  type Permission,
} from "@camera-ftp/shared";
import { PrismaService } from "../../database/prisma.service";
import type { AuthUser } from "../identity/auth.decorators";

const take = GLOBAL_SEARCH_LIMIT;
const contains = (q: string) => ({ contains: q, mode: "insensitive" as const });

/** Jour saisi en AAAA-MM-JJ ou JJ/MM/AAAA, sinon null. */
export function parseSearchDay(q: string): Date | null {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(q);
  const fr = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(q);
  const [y, m, d] = iso ? [iso[1], iso[2], iso[3]] : fr ? [fr[3], fr[2], fr[1]] : [];
  if (!y || !m || !d) return null;
  const date = new Date(`${y}-${m}-${d}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== `${y}-${m}-${d}`
    ? null
    : date;
}

export function exportTab(status: ExportStatus): GlobalSearchRequest["tab"] {
  if (status === "REQUESTED") return "pending";
  return ["APPROVED", "PROCESSING", "READY"].includes(status) ? "ongoing" : "history";
}

export function evidenceTab(
  status: EvidenceStatus,
  renewalRequested: boolean,
): GlobalSearchRequest["tab"] {
  if (status === "REQUESTED" || (status === "ACTIVE" && renewalRequested)) return "pending";
  return status === "ACTIVE" ? "ongoing" : "history";
}

/**
 * Recherche rapide de la console (ADM-03, §11.3) : clients, caméras, dossiers, images, vidéos
 * et demandes. Chaque catégorie n'est cherchée que si le profil a le droit de consulter
 * l'écran correspondant (moindre privilège, IAM-01) ; quelques résultats par catégorie,
 * l'écran détaillé prend le relais.
 */
@Injectable()
export class GlobalSearchService {
  constructor(private readonly prisma: PrismaService) {}

  async search(user: AuthUser, q: string): Promise<GlobalSearchResult> {
    const allowed = (p: Permission) => hasPermission(user.role, p);
    const when = <T>(p: Permission, run: () => Promise<T>) =>
      allowed(p) ? run() : Promise.resolve(null);
    const day = parseSearchDay(q);

    const [clients, cameras, folders, images, videos, requests] = await Promise.all([
      when("clients.read", () => this.clients(q)),
      when("cameras.read", () => this.cameras(q)),
      when("archives.manage", () => this.folders(q, day)),
      // Les images se cherchent par nom de fichier d'origine : 3 caractères au moins.
      when("archives.manage", () => (q.length >= 3 ? this.images(q) : Promise.resolve([]))),
      when("clients.read", () => this.videos(q)),
      when("exports.validate", () => this.requests(q)),
    ]);
    return { q, clients, cameras, folders, images, videos, requests };
  }

  private async clients(q: string) {
    const rows = await this.prisma.client.findMany({
      where: {
        OR: [
          { name: contains(q) },
          { code: contains(q) },
          { login: contains(q) },
          { email: contains(q) },
          { phone: { contains: q.replace(/\s+/g, "") } },
        ],
      },
      select: { id: true, code: true, name: true, login: true, status: true },
      orderBy: { name: "asc" },
      take,
    });
    return rows;
  }

  private async cameras(q: string) {
    const rows = await this.prisma.camera.findMany({
      where: {
        OR: [
          { name: contains(q) },
          { serialNumber: contains(q) },
          { location: contains(q) },
          { client: { name: contains(q) } },
        ],
      },
      select: {
        id: true,
        name: true,
        serialNumber: true,
        status: true,
        client: { select: { name: true } },
      },
      orderBy: { name: "asc" },
      take,
    });
    return rows.map((c) => ({
      id: c.id,
      name: c.name,
      serialNumber: c.serialNumber,
      status: c.status,
      clientName: c.client?.name ?? null,
    }));
  }

  private async folders(q: string, day: Date | null) {
    const rows = await this.prisma.dayFolder.findMany({
      where: {
        deletedAt: null,
        ...(day
          ? { day }
          : { OR: [{ client: { name: contains(q) } }, { camera: { name: contains(q) } }] }),
      },
      select: {
        id: true,
        day: true,
        clientId: true,
        cameraId: true,
        imageCount: true,
        visibility: true,
        client: { select: { name: true } },
        camera: { select: { name: true } },
      },
      orderBy: { day: "desc" },
      take,
    });
    return rows.map((f) => ({
      id: f.id,
      day: f.day.toISOString().slice(0, 10),
      clientId: f.clientId,
      clientName: f.client.name,
      cameraId: f.cameraId,
      cameraName: f.camera.name,
      imageCount: f.imageCount,
      visibility: f.visibility,
    }));
  }

  private async images(q: string) {
    const rows = await this.prisma.image.findMany({
      where: { originalFilename: contains(q), status: { not: "DELETED" } },
      select: {
        id: true,
        originalFilename: true,
        capturedAt: true,
        receivedAt: true,
        clientId: true,
        cameraId: true,
        client: { select: { name: true } },
        camera: { select: { name: true } },
      },
      orderBy: { receivedAt: "desc" },
      take,
    });
    return rows.map((i) => ({
      id: i.id.toString(),
      originalFilename: i.originalFilename ?? "",
      capturedAt: (i.capturedAt ?? i.receivedAt).toISOString(),
      clientId: i.clientId,
      clientName: i.client.name,
      cameraId: i.cameraId,
      cameraName: i.camera.name,
    }));
  }

  private async videos(q: string) {
    const rows = await this.prisma.timelapseVideo.findMany({
      where: { OR: [{ name: contains(q) }, { client: { name: contains(q) } }] },
      select: {
        id: true,
        name: true,
        status: true,
        clientId: true,
        createdAt: true,
        client: { select: { name: true } },
        camera: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
      take,
    });
    return rows.map((v) => ({
      id: v.id,
      name: v.name,
      status: v.status,
      clientId: v.clientId,
      clientName: v.client.name,
      cameraName: v.camera.name,
      createdAt: v.createdAt.toISOString(),
    }));
  }

  private async requests(q: string): Promise<GlobalSearchRequest[]> {
    const [exports, evidences] = await Promise.all([
      this.prisma.exportRequest.findMany({
        where: { OR: [{ client: { name: contains(q) } }, { reason: contains(q) }] },
        select: {
          id: true,
          status: true,
          createdAt: true,
          client: { select: { name: true } },
          camera: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
        take,
      }),
      this.prisma.evidenceProtection.findMany({
        where: {
          OR: [
            { client: { name: contains(q) } },
            { reason: contains(q) },
            { incidentReference: contains(q) },
          ],
        },
        select: {
          id: true,
          status: true,
          renewalRequested: true,
          createdAt: true,
          client: { select: { name: true } },
          camera: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
        take,
      }),
    ]);
    return [
      ...exports.map((e) => ({
        id: e.id,
        kind: "EXPORT" as const,
        clientName: e.client.name,
        cameraName: e.camera?.name ?? null,
        status: e.status,
        receivedAt: e.createdAt.toISOString(),
        tab: exportTab(e.status),
      })),
      ...evidences.map((e) => ({
        id: e.id,
        kind: "EVIDENCE" as const,
        clientName: e.client.name,
        cameraName: e.camera.name,
        status: e.status,
        receivedAt: e.createdAt.toISOString(),
        tab: evidenceTab(e.status, e.renewalRequested),
      })),
    ]
      .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
      .slice(0, take);
  }
}
