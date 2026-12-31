import { Injectable, Logger } from "@nestjs/common";
import {
  type AuditCategory,
  AUDIT_ACTIONS,
  type AuditLogEntry,
  type AuditQuery,
  type AuditSortField,
  auditActionLabel,
  type KnownAuditAction,
  type Paginated,
  type SortOrder,
} from "@camera-ftp/shared";
import { Prisma, type Role as UserRole } from "@prisma/client";
import type { RequestMeta } from "../../common/request-meta";
import { PrismaService } from "../../database/prisma.service";

export interface AuditActor {
  userId: string | null;
  role: UserRole | null;
  label: string;
}

export const UNKNOWN_ACTOR: AuditActor = { userId: null, role: null, label: "Inconnu" };
export const SYSTEM_ACTOR: AuditActor = { userId: null, role: null, label: "Système" };

export interface AuditRecordInput {
  action: KnownAuditAction | (string & {});
  actor: AuditActor;
  meta: RequestMeta;
  result?: "SUCCESS" | "FAILURE";
  category?: AuditCategory;
  target?: { type: string; id?: string | null; label?: string | null };
  clientId?: string | null;
  reason?: string | null;
  /** Contexte complémentaire. Ne jamais y mettre de secret, d'OTP, de jeton ni d'URL signée. */
  metadata?: Record<string, unknown>;
}

const FORBIDDEN_METADATA_KEYS = /pass(word)?|otp|code|token|secret|signature|url/i;

/**
 * Journal d'audit (IAM-07, §15.3). Append-only : la base refuse toute mise à jour ou suppression
 * (trigger `audit_logs_no_update_delete`). Un échec d'écriture du journal ne doit jamais
 * faire échouer silencieusement l'action : il est consigné dans les logs techniques.
 */
/** Tri du journal (PH-14) ; la date puis l'identifiant départagent les égalités. */
function auditOrderBy(query: AuditQuery): Prisma.AuditLogOrderByWithRelationInput[] {
  const order: SortOrder = query.order ?? "desc";
  const byColumn: Record<AuditSortField, Prisma.AuditLogOrderByWithRelationInput> = {
    occurredAt: { occurredAt: order },
    actor: { actorLabel: order },
    action: { action: order },
    target: { entityLabel: { sort: order, nulls: "last" } },
    ipAddress: { ipAddress: { sort: order, nulls: "last" } },
  };
  return [byColumn[query.sort ?? "occurredAt"], { occurredAt: "desc" }, { id: "desc" }];
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  async record(input: AuditRecordInput, tx?: Prisma.TransactionClient): Promise<string> {
    const db = tx ?? this.prisma;
    const known = (AUDIT_ACTIONS as Record<string, { category: AuditCategory }>)[input.action];
    const category = input.category ?? known?.category ?? "DATA";
    const metadata = input.metadata ? sanitizeMetadata(input.metadata) : undefined;

    const rows = await db.$queryRaw<{ ref: string }[]>`
      SELECT 'AUD-' || to_char(now() AT TIME ZONE 'Africa/Douala', 'YYYY') || '-' || lpad(nextval('audit_log_reference_seq')::text, 5, '0') AS ref`;
    const reference = rows[0]?.ref ?? `AUD-${Date.now()}`;

    await db.auditLog.create({
      data: {
        reference,
        action: input.action,
        category,
        success: (input.result ?? "SUCCESS") === "SUCCESS",
        actorUserId: input.actor.userId,
        actorRole: input.actor.role,
        actorLabel: input.actor.label.slice(0, 150),
        entityType: input.target?.type ?? null,
        entityId: input.target?.id ?? null,
        entityLabel: input.target?.label?.slice(0, 255) ?? null,
        clientId: input.clientId ?? null,
        reason: input.reason ?? null,
        ipAddress: input.meta.ip,
        userAgent: input.meta.userAgent,
        requestId: input.meta.requestId,
        details: metadata as Prisma.InputJsonValue | undefined,
      },
    });
    return reference;
  }

  /** Variante qui n'interrompt jamais l'appelant (événements de sécurité en marge d'un refus). */
  async recordSafely(input: AuditRecordInput): Promise<void> {
    try {
      await this.record(input);
    } catch (error) {
      this.logger.error(
        JSON.stringify({
          msg: "Audit write failed",
          action: input.action,
          error: (error as Error).message,
        }),
      );
    }
  }

  async search(
    query: Required<Pick<AuditQuery, "page" | "limit">> & AuditQuery,
    scope: { clientId?: string } = {},
  ): Promise<Paginated<AuditLogEntry>> {
    const where = this.buildWhere(query, scope);
    const page = Number(query.page);
    const limit = Number(query.limit);
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        where,
        orderBy: auditOrderBy(query),
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return { items: rows.map(toEntry), total, page, limit };
  }

  async exportCsv(query: AuditQuery): Promise<string> {
    const where = this.buildWhere(query, {});
    const rows = await this.prisma.auditLog.findMany({
      where,
      orderBy: auditOrderBy(query),
      take: 50_000,
    });
    const header = [
      "reference",
      "date_douala",
      "utilisateur",
      "role",
      "action",
      "libelle",
      "categorie",
      "resultat",
      "cible",
      "client_id",
      "motif",
      "ip",
      "request_id",
    ];
    const lines = rows.map((r) =>
      [
        r.reference,
        r.occurredAt.toLocaleString("fr-FR", { timeZone: "Africa/Douala" }),
        r.actorLabel,
        r.actorRole ?? "",
        r.action,
        auditActionLabel(r.action),
        r.category,
        resultOf(r),
        r.entityLabel ?? r.entityId ?? "",
        r.clientId ?? "",
        r.reason ?? "",
        r.ipAddress ?? "",
        r.requestId ?? "",
      ]
        .map(csvCell)
        .join(";"),
    );
    return "﻿" + [header.join(";"), ...lines].join("\r\n");
  }

  /** Acteurs ayant au moins une entrée, pour le filtre « Utilisateur » de l'écran. */
  async listActors(): Promise<{ id: string; label: string }[]> {
    const rows = await this.prisma.auditLog.findMany({
      where: { actorUserId: { not: null } },
      distinct: ["actorUserId"],
      select: { actorUserId: true, actorLabel: true },
      orderBy: { actorUserId: "asc" },
      take: 500,
    });
    return rows.map((r) => ({ id: r.actorUserId as string, label: r.actorLabel }));
  }

  private buildWhere(query: AuditQuery, scope: { clientId?: string }): Prisma.AuditLogWhereInput {
    const where: Prisma.AuditLogWhereInput = {};
    if (scope.clientId) where.clientId = scope.clientId;
    else if (query.clientId) where.clientId = query.clientId;
    if (query.actorUserId) where.actorUserId = query.actorUserId;
    if (query.action) where.action = { startsWith: query.action };
    if (query.category) where.category = query.category;
    if (query.result) where.success = query.result === "SUCCESS";
    if (query.from || query.to)
      where.occurredAt = { gte: query.from as Date | undefined, lte: query.to as Date | undefined };
    if (query.search) {
      where.OR = [
        { actorLabel: { contains: query.search, mode: "insensitive" } },
        { entityLabel: { contains: query.search, mode: "insensitive" } },
        { reference: { contains: query.search, mode: "insensitive" } },
      ];
    }
    return where;
  }
}

function toEntry(r: Prisma.AuditLogGetPayload<object>): AuditLogEntry {
  return {
    id: r.id.toString(),
    reference: r.reference,
    occurredAt: r.occurredAt.toISOString(),
    actorUserId: r.actorUserId,
    actorLabel: r.actorLabel,
    actorRole: r.actorRole,
    action: r.action,
    actionLabel: auditActionLabel(r.action),
    category: r.category,
    result: resultOf(r),
    targetType: r.entityType,
    targetId: r.entityId,
    targetLabel: r.entityLabel,
    clientId: r.clientId,
    reason: r.reason,
    ip: r.ipAddress,
  };
}

function resultOf(r: { success: boolean }): "SUCCESS" | "FAILURE" {
  return r.success ? "SUCCESS" : "FAILURE";
}

function sanitizeMetadata(input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    out[key] = FORBIDDEN_METADATA_KEYS.test(key) ? "[redacted]" : value;
  }
  return out;
}

function csvCell(value: string): string {
  // Neutralise l'injection de formules dans un tableur.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[;"\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
