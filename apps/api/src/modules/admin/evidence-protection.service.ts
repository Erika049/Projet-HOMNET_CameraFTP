import { Injectable, Logger } from "@nestjs/common";
import type { EvidenceStatus, Prisma } from "@prisma/client";
import { notFound, unprocessable } from "../../common/errors";
import { type RequestMeta, SYSTEM_META } from "../../common/request-meta";
import { PrismaService } from "../../database/prisma.service";
import {
  type AuditActor,
  type AuditRecordInput,
  AuditService,
  SYSTEM_ACTOR,
} from "../audit/audit.service";
import { actorOf, type AuthUser } from "../identity/auth.decorators";
import { NotificationsService } from "../notifications/notifications.service";
import type { TemplatePayload } from "../notifications/templates";

const DAY_MS = 24 * 60 * 60 * 1000;

const PROTECTION_INCLUDE = {
  camera: { select: { name: true } },
  client: { select: { name: true, code: true } },
} satisfies Prisma.EvidenceProtectionInclude;

type ProtectionRecord = Prisma.EvidenceProtectionGetPayload<{ include: typeof PROTECTION_INCLUDE }>;

const dayFormat = new Intl.DateTimeFormat("fr-FR", {
  timeZone: "Africa/Douala",
  dateStyle: "long",
});
const dateTimeFormat = new Intl.DateTimeFormat("fr-FR", {
  timeZone: "Africa/Douala",
  dateStyle: "short",
  timeStyle: "short",
});

export function protectionPeriod(p: Pick<ProtectionRecord, "periodStart" | "periodEnd">): string {
  return `du ${dateTimeFormat.format(p.periodStart)} au ${dateTimeFormat.format(p.periodEnd)}`;
}

/**
 * Prolongation : la nouvelle durée court depuis la fin actuelle si elle est encore à venir,
 * sinon depuis maintenant (aucun jour perdu, aucun jour offert).
 */
export function extendedUntil(current: Date | null, durationDays: number, now: Date): Date {
  const base = current && current > now ? current : now;
  return new Date(base.getTime() + durationDays * DAY_MS);
}

/**
 * Protection des preuves côté HOMNET (§12.3, CON-06, décision PC-8) :
 * - validation avec durée et paiement reçu ou non (sans paiement en ligne : la protection est
 *   active à titre provisoire en attendant le paiement) ;
 * - renouvellement à la demande du client, accepté (nouvelle durée) ou refusé (motif) ;
 * - levée motivée par une personne habilitée (`exports.validate`), fin automatique à échéance.
 * Une protection REQUESTED ou ACTIVE suspend la suppression automatique des images couvertes
 * (purges) ; LIFTED, EXPIRED et REJECTED ne protègent plus.
 * Chaque transition est conditionnelle (statut relu) : deux décisions concurrentes ne peuvent
 * pas s'appliquer toutes les deux.
 */
@Injectable()
export class EvidenceProtectionService {
  private readonly logger = new Logger(EvidenceProtectionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  async validate(
    actor: AuthUser,
    id: string,
    input: { durationDays: number; paid: boolean },
    meta: RequestMeta,
  ): Promise<void> {
    const now = new Date();
    const protectedUntil = new Date(now.getTime() + input.durationDays * DAY_MS);
    const p = await this.transition(
      id,
      { status: "REQUESTED" },
      {
        status: "ACTIVE",
        validatedById: actor.id,
        validatedAt: now,
        protectedUntil,
        isPaid: input.paid,
      },
      "EVIDENCE_NOT_PENDING",
      "Cette demande a déjà été traitée.",
      {
        action: "evidence.validated",
        actor: actorOf(actor),
        meta,
        metadata: {
          durationDays: input.durationDays,
          protectedUntil: protectedUntil.toISOString(),
          paid: input.paid,
        },
      },
    );
    await this.notify("evidence.validated", p, {
      protectedUntil: dayFormat.format(protectedUntil),
      paymentPending: input.paid ? "" : "1",
    });
  }

  async reject(actor: AuthUser, id: string, reason: string, meta: RequestMeta): Promise<void> {
    await this.transition(
      id,
      { status: "REQUESTED" },
      { status: "REJECTED", validatedById: actor.id, liftReason: reason },
      "EVIDENCE_NOT_PENDING",
      "Cette demande a déjà été traitée.",
      { action: "evidence.rejected", actor: actorOf(actor), meta, reason },
    );
  }

  async approveRenewal(
    actor: AuthUser,
    id: string,
    durationDays: number,
    meta: RequestMeta,
  ): Promise<void> {
    const current = await this.find(id);
    const protectedUntil = extendedUntil(current.protectedUntil, durationDays, new Date());
    const p = await this.transition(
      id,
      { status: "ACTIVE", renewalRequested: true, updatedAt: current.updatedAt },
      {
        protectedUntil,
        renewalRequested: false,
        renewalCount: { increment: 1 },
      },
      "EVIDENCE_NO_RENEWAL",
      "Aucune demande de renouvellement n'est en attente pour cette protection.",
      {
        action: "evidence.renewed",
        actor: actorOf(actor),
        meta,
        metadata: {
          durationDays,
          previousUntil: current.protectedUntil?.toISOString() ?? null,
          protectedUntil: protectedUntil.toISOString(),
        },
      },
    );
    await this.notify("evidence.renewed", p, { protectedUntil: dayFormat.format(protectedUntil) });
  }

  async rejectRenewal(
    actor: AuthUser,
    id: string,
    reason: string,
    meta: RequestMeta,
  ): Promise<void> {
    const p = await this.transition(
      id,
      { status: "ACTIVE", renewalRequested: true },
      { renewalRequested: false },
      "EVIDENCE_NO_RENEWAL",
      "Aucune demande de renouvellement n'est en attente pour cette protection.",
      { action: "evidence.renewal_rejected", actor: actorOf(actor), meta, reason },
    );
    await this.notify("evidence.renewal_rejected", p, {
      reason,
      protectedUntil: p.protectedUntil ? dayFormat.format(p.protectedUntil) : "",
    });
  }

  /** Paiement reçu hors ligne : la protection n'est plus provisoire. */
  async markPaid(actor: AuthUser, id: string, meta: RequestMeta): Promise<void> {
    await this.transition(
      id,
      { status: "ACTIVE", isPaid: false },
      { isPaid: true },
      "EVIDENCE_NOT_PAYABLE",
      "Seule une protection active en attente de paiement peut être marquée payée.",
      { action: "evidence.paid", actor: actorOf(actor), meta },
    );
  }

  /** Levée par une personne habilitée (§12.3), par exemple faute de paiement (PC-8). */
  async lift(actor: AuthUser, id: string, reason: string, meta: RequestMeta): Promise<void> {
    const p = await this.transition(
      id,
      { status: { in: ["REQUESTED", "ACTIVE"] satisfies EvidenceStatus[] } },
      { status: "LIFTED", liftedAt: new Date(), liftReason: reason, renewalRequested: false },
      "EVIDENCE_NOT_ACTIVE",
      "Cette protection n'est plus en vigueur.",
      { action: "evidence.lifted", actor: actorOf(actor), meta, reason },
    );
    await this.notify("evidence.ended", p, { cause: `levée par HOMNET (${reason})` });
  }

  /** Fin automatique des protections dont la durée est échue. */
  async expireDue(now = new Date()): Promise<number> {
    const due = await this.prisma.evidenceProtection.findMany({
      where: { status: "ACTIVE", protectedUntil: { lte: now } },
      include: PROTECTION_INCLUDE,
      take: 200,
    });
    let count = 0;
    for (const p of due) {
      const updated = await this.prisma.$transaction(async (db) => {
        const res = await db.evidenceProtection.updateMany({
          where: { id: p.id, status: "ACTIVE", protectedUntil: p.protectedUntil },
          data: { status: "EXPIRED", renewalRequested: false },
        });
        if (res.count !== 1) return false;
        await this.audit.record(
          {
            ...this.auditBase(p, SYSTEM_ACTOR, SYSTEM_META),
            action: "evidence.expired",
            metadata: { protectedUntil: p.protectedUntil?.toISOString() ?? null },
          },
          db,
        );
        return true;
      });
      if (!updated) continue;
      count += 1;
      await this.notify("evidence.ended", p, {
        cause: `durée de protection échue le ${dayFormat.format(p.protectedUntil as Date)}`,
      });
    }
    return count;
  }

  // ---------------------------------------------------------------------------

  private async find(id: string): Promise<ProtectionRecord> {
    const p = await this.prisma.evidenceProtection.findUnique({
      where: { id },
      include: PROTECTION_INCLUDE,
    });
    if (!p) throw notFound("EVIDENCE_NOT_FOUND", "Demande de protection introuvable.");
    return p;
  }

  /** Transition conditionnelle + audit dans la même transaction ; renvoie la protection à jour. */
  private async transition(
    id: string,
    expected: Prisma.EvidenceProtectionWhereInput,
    data: Prisma.EvidenceProtectionUpdateManyMutationInput & { validatedById?: string },
    errorCode: string,
    errorMessage: string,
    audit: {
      action: AuditRecordInput["action"];
      actor: AuditActor;
      meta: RequestMeta;
      reason?: string;
      metadata?: Record<string, unknown>;
    },
  ): Promise<ProtectionRecord> {
    const before = await this.find(id);
    return this.prisma.$transaction(async (db) => {
      const res = await db.evidenceProtection.updateMany({
        where: { ...expected, id },
        data: data as Prisma.EvidenceProtectionUncheckedUpdateManyInput,
      });
      if (res.count !== 1) throw unprocessable(errorCode, errorMessage);
      await this.audit.record({ ...this.auditBase(before, audit.actor, audit.meta), ...audit }, db);
      return db.evidenceProtection.findUniqueOrThrow({
        where: { id },
        include: PROTECTION_INCLUDE,
      });
    });
  }

  private auditBase(p: ProtectionRecord, actor: AuditActor, meta: RequestMeta) {
    return {
      actor,
      meta,
      target: {
        type: "evidence_protection",
        id: p.id,
        label: `${p.client.code} · ${p.camera.name}`,
      },
      clientId: p.clientId,
    };
  }

  private async notify(
    event:
      "evidence.validated" | "evidence.renewed" | "evidence.renewal_rejected" | "evidence.ended",
    p: ProtectionRecord,
    payload: TemplatePayload,
  ): Promise<void> {
    try {
      await this.notifications.notify({
        event,
        clientId: p.clientId,
        payload: { cameraName: p.camera.name, period: protectionPeriod(p), ...payload },
      });
    } catch (error) {
      // La décision est enregistrée ; l'échec d'envoi est journalisé.
      this.logger.warn(`Notification ${event} non envoyée (${p.id}) : ${(error as Error).message}`);
    }
  }
}
