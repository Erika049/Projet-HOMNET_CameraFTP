import { Inject, Injectable } from "@nestjs/common";
import type {
  AdminPasswordResetInput,
  AdminPasswordResetResult,
  AuditLogEntry,
  ClientCreated,
  ClientCreateInput,
  ClientDetail,
  ClientListQuery,
  ClientSummary,
  ClientUpdateInput,
  MyAccount,
  Paginated,
} from "@camera-ftp/shared";
import { type Client, Prisma, type SubscriptionStatus, type User } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { conflict, notFound, unprocessable } from "../../common/errors";
import type { RequestMeta } from "../../common/request-meta";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { PrismaService } from "../../database/prisma.service";
import { type AuditActor, AuditService, SYSTEM_ACTOR } from "../audit/audit.service";
import { formatDouala } from "../identity/auth.service";
import { actorOf, type AuthUser } from "../identity/auth.decorators";
import { FileAccessService } from "../identity/file-access.service";
import { ACTIVATION_TTL_HOURS, PasswordResetService } from "../identity/password-reset.service";
import { PasswordService } from "../identity/password.service";
import { SessionStateService } from "../identity/session-state.service";
import { TokenService } from "../identity/token.service";
import { NotificationsService } from "../notifications/notifications.service";
import { ClientSubscriptionsService } from "../subscriptions/client-subscriptions.service";
import { ClientLifecycleHooks } from "./client-lifecycle.hooks";

type ClientWithUsers = Client & { users: User[] };
const DAY_MS = 86_400_000;

/**
 * Comptes clients (IAM-02, IAM-03, IAM-06 côté HOMNET, ABO-04) :
 * création avec espace isolé, modification, désactivation, réactivation et résiliation.
 */
@Injectable()
export class ClientsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly resets: PasswordResetService,
    private readonly tokens: TokenService,
    private readonly sessions: SessionStateService,
    private readonly files: FileAccessService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly hooks: ClientLifecycleHooks,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly subscriptions: ClientSubscriptionsService,
  ) {}

  // -------------------------------------------------------------------------
  // Lecture
  // -------------------------------------------------------------------------

  async list(
    query: Required<Pick<ClientListQuery, "page" | "limit">> & ClientListQuery,
  ): Promise<Paginated<ClientSummary>> {
    const where: Prisma.ClientWhereInput = {};
    if (query.status) where.status = query.status;
    if (query.search) {
      where.OR = [
        { name: { contains: query.search, mode: "insensitive" } },
        { code: { contains: query.search, mode: "insensitive" } },
        { login: { contains: query.search, mode: "insensitive" } },
        { contactName: { contains: query.search, mode: "insensitive" } },
        { email: { contains: query.search, mode: "insensitive" } },
      ];
    }
    const page = Number(query.page);
    const limit = Number(query.limit);
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.client.count({ where }),
      this.prisma.client.findMany({
        where,
        orderBy: { code: "asc" },
        skip: (page - 1) * limit,
        take: limit,
        include: { subscriptions: OPEN_SUBSCRIPTION_INCLUDE },
      }),
    ]);
    return {
      items: rows.map((c) => toSummary(c, offerNameOf(c))),
      total,
      page,
      limit,
    };
  }

  async detail(id: string): Promise<ClientDetail> {
    const client = await this.find(id);
    const owner = this.owner(client);
    let account: ClientDetail["account"] = null;
    if (owner) {
      const failedLogins24h = await this.prisma.auditLog.count({
        where: {
          actorUserId: owner.id,
          action: "auth.login.failed",
          occurredAt: { gte: new Date(Date.now() - DAY_MS) },
        },
      });
      const activationPending = !owner.passwordChangedAt && !owner.lastLoginAt;
      account = {
        userId: owner.id,
        login: owner.login,
        lastLoginAt: owner.lastLoginAt?.toISOString() ?? null,
        otpChannel:
          owner.lastOtpChannel === "WHATSAPP" || owner.lastOtpChannel === "SMS"
            ? owner.lastOtpChannel
            : null,
        failedLogins24h,
        passwordChangedAt: owner.passwordChangedAt?.toISOString() ?? null,
        mustChangePassword: owner.mustChangePassword,
        activationPending,
      };
    }
    const subscription = await this.subscriptions.current(id);
    return {
      ...toSummary(client, subscription?.planName ?? null),
      ...detailFields(client),
      account,
      subscription,
    };
  }

  async activity(id: string, limit = 5): Promise<AuditLogEntry[]> {
    await this.find(id);
    const page = await this.audit.search({ page: 1, limit, clientId: id });
    return page.items;
  }

  // -------------------------------------------------------------------------
  // Création (IAM-02, REC-001, REC-002)
  // -------------------------------------------------------------------------

  async create(
    actor: AuthUser,
    input: ClientCreateInput & { phone: string; email: string; login: string },
    meta: RequestMeta,
  ): Promise<ClientCreated> {
    const login = input.login;
    const [userTaken, clientTaken] = await Promise.all([
      this.prisma.user.findUnique({ where: { login }, select: { id: true } }),
      this.prisma.client.findUnique({ where: { login }, select: { id: true } }),
    ]);
    if (userTaken || clientTaken)
      throw conflict("LOGIN_TAKEN", "Cet identifiant est déjà utilisé. Choisissez-en un autre.");

    // Mot de passe inutilisable tant que le client n'a pas activé son compte avec le lien reçu.
    const unusable = await this.passwords.hash(randomBytes(32).toString("base64url"));

    let created: { client: ClientWithUsers; link: string; expiresAt: Date };
    try {
      created = await this.prisma.$transaction(async (tx) => {
        const seq = await tx.$queryRaw<{ n: bigint }[]>`SELECT nextval('client_code_seq') AS n`;
        const code = `CLI-${String(seq[0]?.n ?? 0).padStart(4, "0")}`;
        const client = await tx.client.create({
          data: {
            code,
            login,
            name: input.companyName,
            contactName: input.contactName || null,
            email: input.email,
            phone: input.phone,
            address: input.address || null,
            notes: input.adminComment || null,
            // Espace logique isolé, nommé d'après le login (§5.2).
            storagePrefix: `clients/${login}/`,
            users: {
              create: {
                login,
                fullName: input.contactName || input.companyName,
                email: input.email,
                phone: input.phone,
                role: "CLIENT",
                passwordHash: unusable,
              },
            },
          },
          include: { users: true },
        });
        const owner = client.users[0] as User;
        const activation = await this.resets.createActivationLink(owner, tx);
        // Offre attribuée dans la même transaction : pas de client créé sans abonnement.
        await this.subscriptions.assign(
          actor,
          client.id,
          input.planId,
          {
            startsOn: input.startsOn,
            durationDays: input.durationDays,
            priceAmount: input.priceAmount,
          },
          meta,
          tx,
        );
        await this.audit.record(
          {
            action: "client.created",
            actor: actorOf(actor),
            meta,
            target: {
              type: "client",
              id: client.id,
              label: `${client.code} · ${client.name}`,
            },
            clientId: client.id,
            metadata: { login, storagePrefix: client.storagePrefix },
          },
          tx,
        );
        return { client, link: activation.link, expiresAt: activation.expiresAt };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw conflict("LOGIN_TAKEN", "Cet identifiant est déjà utilisé. Choisissez-en un autre.");
      }
      throw error;
    }

    const { client, link, expiresAt } = created;
    const owner = client.users[0] as User;
    const validity = `${ACTIVATION_TTL_HOURS} heures`;
    const payload = {
      companyName: client.name,
      contactName: client.contactName,
      login,
      link,
      validity,
    };
    const redacted = { ...payload, link: "[lien masqué]" };
    const [whatsapp, email] = await Promise.all([
      this.notifications.sendSensitive({
        event: "account.created",
        channel: "WHATSAPP",
        recipient: client.phone,
        userId: owner.id,
        clientId: client.id,
        payload,
        redactedPayload: redacted,
      }),
      this.notifications.sendSensitive({
        event: "account.created",
        channel: "EMAIL",
        recipient: client.email,
        userId: owner.id,
        clientId: client.id,
        payload,
        redactedPayload: redacted,
      }),
    ]);
    const detail = await this.detail(client.id);
    return {
      ...detail,
      activation: {
        sentByWhatsApp: whatsapp.ok,
        sentByEmail: email.ok,
        expiresAt: expiresAt.toISOString(),
      },
    };
  }

  /** Renvoie un lien d'activation à un client qui ne s'est encore jamais connecté. */
  async resendActivation(
    actor: AuthUser,
    id: string,
    meta: RequestMeta,
  ): Promise<{ expiresAt: string }> {
    const client = await this.find(id);
    const owner = this.owner(client);
    if (!owner || owner.passwordChangedAt || owner.lastLoginAt) {
      throw unprocessable(
        "ALREADY_ACTIVATED",
        "Ce compte est déjà activé : utilisez la réinitialisation du mot de passe.",
      );
    }
    if (client.status !== "ACTIVE")
      throw unprocessable("CLIENT_NOT_ACTIVE", "Ce client n'est pas actif.");
    await this.prisma.passwordResetToken.updateMany({
      where: { userId: owner.id, method: "ACTIVATION", usedAt: null, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    const { link, expiresAt } = await this.resets.createActivationLink(owner);
    const payload = {
      companyName: client.name,
      contactName: client.contactName,
      login: client.login,
      link,
      validity: `${ACTIVATION_TTL_HOURS} heures`,
    };
    const redacted = { ...payload, link: "[lien masqué]" };
    await this.notifications.sendSensitive({
      event: "account.created",
      channel: "WHATSAPP",
      recipient: client.phone,
      userId: owner.id,
      clientId: client.id,
      payload,
      redactedPayload: redacted,
    });
    await this.notifications.sendSensitive({
      event: "account.created",
      channel: "EMAIL",
      recipient: client.email,
      userId: owner.id,
      clientId: client.id,
      payload,
      redactedPayload: redacted,
    });
    await this.audit.record({
      action: "client.updated",
      actor: actorOf(actor),
      meta,
      target: { type: "client", id, label: client.name },
      clientId: id,
      reason: "Renvoi du lien d'activation",
    });
    return { expiresAt: expiresAt.toISOString() };
  }

  // -------------------------------------------------------------------------
  // Modification (IAM-03)
  // -------------------------------------------------------------------------

  async update(
    actor: AuthUser,
    id: string,
    input: ClientUpdateInput & { phone?: string; email?: string },
    meta: RequestMeta,
  ): Promise<ClientDetail> {
    const client = await this.find(id);
    const owner = this.owner(client);
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    // Champ du formulaire → colonne du client.
    const fields = {
      companyName: "name",
      contactName: "contactName",
      email: "email",
      phone: "phone",
      address: "address",
      adminComment: "notes",
    } as const;
    for (const [key, column] of Object.entries(fields) as [
      keyof typeof fields,
      (typeof fields)[keyof typeof fields],
    ][]) {
      const next = input[key];
      if (next !== undefined && next !== client[column])
        changes[key] = {
          from: key === "adminComment" ? "…" : client[column],
          to: key === "adminComment" ? "…" : next,
        };
    }
    if (Object.keys(changes).length === 0) return this.detail(id);

    const contactFields = ["email", "phone"].filter((k) => k in changes);
    await this.prisma.$transaction(async (tx) => {
      await tx.client.update({
        where: { id },
        data: {
          name: input.companyName,
          contactName: input.contactName,
          email: input.email,
          phone: input.phone,
          address: input.address,
          notes: input.adminComment,
        },
      });
      if (owner && (contactFields.length || "contactName" in changes)) {
        await tx.user.update({
          where: { id: owner.id },
          data: {
            email: input.email,
            phone: input.phone,
            fullName: input.contactName || undefined,
          },
        });
      }
      await this.audit.record(
        {
          action: contactFields.length ? "client.contact_changed" : "client.updated",
          actor: actorOf(actor),
          meta,
          target: { type: "client", id, label: `${client.code} · ${client.name}` },
          clientId: id,
          metadata: { fields: Object.keys(changes) },
        },
        tx,
      );
    });
    if (owner) await this.sessions.invalidate(owner.id);

    if (contactFields.length && owner) {
      // Prévenir l'ancienne adresse (§5.5) : un changement de coordonnées peut précéder un vol de compte.
      await this.notifications.sendSensitive({
        event: "account.contact_changed",
        channel: "EMAIL",
        recipient: client.email,
        userId: owner.id,
        clientId: id,
        payload: {
          login: client.login,
          fields: contactFields
            .map((f) => (f === "phone" ? "numéro WhatsApp" : "e-mail"))
            .join(", "),
        },
        redactedPayload: { login: client.login, fields: contactFields.join(", ") },
      });
    }
    return this.detail(id);
  }

  // -------------------------------------------------------------------------
  // Désactivation et réactivation (IAM-03, REC-022, REC-023)
  // -------------------------------------------------------------------------

  async disable(
    actor: AuthUser,
    id: string,
    reason: string,
    meta: RequestMeta,
  ): Promise<ClientDetail & { warnings: string[] }> {
    const client = await this.find(id);
    if (client.status === "DEACTIVATED")
      throw unprocessable("ALREADY_DISABLED", "Ce client est déjà désactivé.");
    if (client.status === "TERMINATED")
      throw unprocessable("CLIENT_TERMINATED", "Ce client est résilié.");
    const userIds = client.users.map((u) => u.id);

    await this.prisma.$transaction(async (tx) => {
      await tx.client.update({
        where: { id },
        data: { status: "DEACTIVATED", deactivatedAt: new Date(), deactivationReason: reason },
      });
      await tx.user.updateMany({
        where: { id: { in: userIds } },
        data: { sessionVersion: { increment: 1 } },
      });
      const closed = await this.tokens.revokeAllForUsers(userIds, tx);
      await this.audit.record(
        {
          action: "client.disabled",
          actor: actorOf(actor),
          meta,
          target: { type: "client", id, label: `${client.code} · ${client.name}` },
          clientId: id,
          reason,
          metadata: { sessionsClosed: closed, previousStatus: client.status },
        },
        tx,
      );
    });
    // Accès retiré immédiatement : cache d'autorisation, liens de téléchargement, transferts caméra.
    await this.sessions.invalidate(...userIds);
    await this.files.revokeClientLinks(id);
    const failed = await this.hooks.emit("disabled", id);
    await this.notifications.notify({
      event: "account.disabled",
      clientId: id,
      payload: { companyName: client.name },
    });

    const warnings = failed.length
      ? [`Blocage incomplet côté ${failed.join(", ")} : vérifiez les transferts des caméras.`]
      : [];
    return { ...(await this.detail(id)), warnings };
  }

  async reactivate(
    actor: AuthUser,
    id: string,
    meta: RequestMeta,
  ): Promise<ClientDetail & { warnings: string[] }> {
    const client = await this.find(id);
    if (client.status !== "DEACTIVATED")
      throw unprocessable("NOT_DISABLED", "Seul un client désactivé peut être réactivé.");
    await this.prisma.$transaction(async (tx) => {
      // L'abonnement n'est pas touché : un abonnement expiré reste expiré (§5.4).
      await tx.client.update({
        where: { id },
        data: { status: "ACTIVE", deactivatedAt: null, deactivationReason: null },
      });
      await this.audit.record(
        {
          action: "client.reactivated",
          actor: actorOf(actor),
          meta,
          target: { type: "client", id, label: `${client.code} · ${client.name}` },
          clientId: id,
        },
        tx,
      );
    });
    await this.sessions.invalidate(...client.users.map((u) => u.id));
    const failed = await this.hooks.emit("reactivated", id);
    await this.notifications.notify({
      event: "account.reactivated",
      clientId: id,
      payload: { companyName: client.name },
    });
    const warnings = failed.length
      ? [`Réactivation incomplète côté ${failed.join(", ")} : vérifiez les transferts des caméras.`]
      : [];
    return { ...(await this.detail(id)), warnings };
  }

  // -------------------------------------------------------------------------
  // Réinitialisation du mot de passe par HOMNET (IAM-06, 3e niveau de PC-6)
  // -------------------------------------------------------------------------

  async resetCredentials(
    actor: AuthUser,
    id: string,
    input: AdminPasswordResetInput,
    meta: RequestMeta,
  ): Promise<AdminPasswordResetResult> {
    const client = await this.find(id);
    if (client.status === "DEACTIVATED" || client.status === "TERMINATED") {
      throw unprocessable(
        "CLIENT_NOT_ACTIVE",
        "Ce client n'est pas actif : réactivez-le avant de réinitialiser son mot de passe.",
      );
    }
    const owner = this.owner(client);
    if (!owner) throw notFound("USER_NOT_FOUND", "Aucun compte de connexion pour ce client.");
    return this.resets.adminReset(actorOf(actor), owner.id, input, meta);
  }

  // -------------------------------------------------------------------------
  // Résiliation (ABO-04, PC-9)
  //   J0 : demande → accès maintenu 30 jours, annulable par le client sans HOMNET ;
  //   J30 : accès fermé, caméras bloquées, export possible sur demande pendant 30 jours ;
  //   J60 : fin de la fenêtre d'export → suppression par le moteur de conservation (Dév. 4).
  // -------------------------------------------------------------------------

  async requestTermination(
    actor: AuditActor,
    id: string,
    reason: string,
    meta: RequestMeta,
  ): Promise<ClientDetail> {
    const client = await this.find(id);
    if (client.status !== "ACTIVE") {
      throw unprocessable(
        "TERMINATION_NOT_ALLOWED",
        "La résiliation n'est possible que pour un client actif.",
      );
    }
    const now = new Date();
    const accessEndsAt = new Date(now.getTime() + this.config.TERMINATION_ACCESS_DAYS * DAY_MS);
    const exportEndsAt = new Date(accessEndsAt.getTime() + this.config.GRACE_PERIOD_DAYS * DAY_MS);
    await this.prisma.$transaction(async (tx) => {
      await tx.client.update({
        where: { id },
        data: {
          status: "TERMINATING",
          terminationRequestedAt: now,
          terminationReason: reason,
          accessEndsAt,
          exportEndsAt,
        },
      });
      await this.audit.record(
        {
          action: "client.termination_requested",
          actor,
          meta,
          target: { type: "client", id, label: `${client.code} · ${client.name}` },
          clientId: id,
          reason,
          metadata: {
            accessEndsAt: accessEndsAt.toISOString(),
            exportEndsAt: exportEndsAt.toISOString(),
          },
        },
        tx,
      );
    });
    await this.sessions.invalidate(...client.users.map((u) => u.id));
    await this.notifications.notify({
      event: "termination.requested",
      clientId: id,
      payload: { companyName: client.name, accessEndsOn: formatDate(accessEndsAt) },
    });
    return this.detail(id);
  }

  async cancelTermination(actor: AuditActor, id: string, meta: RequestMeta): Promise<ClientDetail> {
    const client = await this.find(id);
    if (
      client.status !== "TERMINATING" ||
      !client.accessEndsAt ||
      client.accessEndsAt <= new Date()
    ) {
      throw unprocessable(
        "TERMINATION_NOT_CANCELLABLE",
        "Aucune résiliation en cours ne peut être annulée.",
      );
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.client.update({
        where: { id },
        data: {
          status: "ACTIVE",
          terminationRequestedAt: null,
          terminationReason: null,
          accessEndsAt: null,
          exportEndsAt: null,
        },
      });
      await this.audit.record(
        {
          action: "client.termination_cancelled",
          actor,
          meta,
          target: { type: "client", id, label: `${client.code} · ${client.name}` },
          clientId: id,
        },
        tx,
      );
    });
    await this.sessions.invalidate(...client.users.map((u) => u.id));
    return this.detail(id);
  }

  /** Tâche planifiée : ferme l'accès des résiliations arrivées à échéance. */
  async closeExpiredTerminations(
    now = new Date(),
    meta: RequestMeta = { ip: null, userAgent: "scheduler", requestId: null },
  ): Promise<number> {
    const due = await this.prisma.client.findMany({
      where: { status: "TERMINATING", accessEndsAt: { lte: now } },
      include: { users: true },
    });
    for (const client of due) {
      const userIds = client.users.map((u) => u.id);
      const exportEndsAt = new Date(
        (client.accessEndsAt ?? now).getTime() + this.config.GRACE_PERIOD_DAYS * DAY_MS,
      );
      const updated = await this.prisma.$transaction(async (tx) => {
        const claimed = await tx.client.updateMany({
          where: { id: client.id, status: "TERMINATING" },
          data: { status: "TERMINATED", terminatedAt: now, exportEndsAt },
        });
        if (claimed.count !== 1) return false;
        await tx.user.updateMany({
          where: { id: { in: userIds } },
          data: { sessionVersion: { increment: 1 } },
        });
        await this.tokens.revokeAllForUsers(userIds, tx);
        // L'offre n'est plus active une fois l'accès fermé (§13.2 « Résilié »).
        await tx.subscription.updateMany({
          where: { clientId: client.id, status: { not: "TERMINATED" } },
          data: { status: "TERMINATED", terminatedAt: now },
        });
        await this.audit.record(
          {
            action: "client.terminated",
            actor: SYSTEM_ACTOR,
            meta,
            target: {
              type: "client",
              id: client.id,
              label: `${client.code} · ${client.name}`,
            },
            clientId: client.id,
            metadata: { exportEndsAt: exportEndsAt.toISOString() },
          },
          tx,
        );
        return true;
      });
      if (!updated) continue;
      await this.sessions.invalidate(...userIds);
      await this.files.revokeClientLinks(client.id);
      await this.hooks.emit("terminated", client.id, exportEndsAt);
      await this.notifications.notify({
        event: "termination.access_closed",
        clientId: client.id,
        payload: { companyName: client.name, exportEndsOn: formatDate(exportEndsAt) },
      });
      await this.notifications.notify({
        event: "grace.started",
        clientId: client.id,
        payload: { companyName: client.name, deletionOn: formatDate(exportEndsAt) },
      });
    }
    return due.length;
  }

  async myAccount(user: AuthUser): Promise<MyAccount> {
    const client = await this.find(user.clientId ?? "");
    return {
      companyName: client.name,
      login: client.login,
      status: client.status,
      terminationRequestedAt: client.terminationRequestedAt?.toISOString() ?? null,
      accessEndsAt: client.accessEndsAt?.toISOString() ?? null,
      canCancelTermination:
        client.status === "TERMINATING" &&
        !!client.accessEndsAt &&
        client.accessEndsAt > new Date(),
    };
  }

  // -------------------------------------------------------------------------

  private async find(id: string): Promise<ClientWithUsers> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw notFound("CLIENT_NOT_FOUND", "Client introuvable.");
    const client = await this.prisma.client.findUnique({
      where: { id },
      include: { users: { orderBy: { createdAt: "asc" } } },
    });
    if (!client) throw notFound("CLIENT_NOT_FOUND", "Client introuvable.");
    return client;
  }

  /** Compte de connexion principal du client (celui qui porte son login). */
  private owner(client: ClientWithUsers): User | undefined {
    return client.users.find((u) => u.login === client.login) ?? client.users[0];
  }
}

/** Abonnement « courant » pour affichage : statut donnant droit ou suspendu. */
const OPEN_SUBSCRIPTION_INCLUDE = {
  where: {
    status: { in: ["ACTIVE", "GRACE_PERIOD", "SUSPENDED"] as SubscriptionStatus[] },
  },
  orderBy: { startsAt: "desc" as const },
  take: 1,
  include: { plan: { select: { name: true } } },
};

type ClientWithOffer = Client & {
  subscriptions?: { plan: { name: string } }[];
};

function offerNameOf(c: ClientWithOffer): string | null {
  return c.subscriptions?.[0]?.plan.name ?? null;
}

function toSummary(c: ClientWithOffer, offerName: string | null = null): ClientSummary {
  return {
    id: c.id,
    code: c.code,
    login: c.login,
    companyName: c.name,
    contactName: c.contactName,
    email: c.email,
    phone: c.phone,
    status: c.status,
    accessEndsAt: c.accessEndsAt?.toISOString() ?? null,
    offerName,
    createdAt: c.createdAt.toISOString(),
  };
}

function detailFields(c: Client) {
  return {
    address: c.address,
    adminComment: c.notes,
    disabledAt: c.deactivatedAt?.toISOString() ?? null,
    disabledReason: c.deactivationReason,
    terminationRequestedAt: c.terminationRequestedAt?.toISOString() ?? null,
    terminationReason: c.terminationReason,
    exportEndsAt: c.exportEndsAt?.toISOString() ?? null,
    terminatedAt: c.terminatedAt?.toISOString() ?? null,
    storagePrefix: c.storagePrefix,
  };
}

function formatDate(date: Date): string {
  return date.toLocaleDateString("fr-FR", { timeZone: "Africa/Douala" });
}
