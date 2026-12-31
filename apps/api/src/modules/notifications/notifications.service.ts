import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import type {
  NotificationChannel,
  NotificationEvent,
  OtpChannel,
  Paginated,
  PortalNotification,
} from "@camera-ftp/shared";
import type { Notification, Prisma } from "@prisma/client";
import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { PrismaService } from "../../database/prisma.service";
import { RedisService } from "../../common/redis/redis.service";
import { PlatformSettingsService } from "../../common/settings/platform-settings.service";
import { EmailProvider } from "./providers/email.provider";
import {
  MessagingError,
  type MessagingProvider,
  SMS_PROVIDER,
  WHATSAPP_PROVIDER,
} from "./providers/messaging.provider";
import { EVENT_TEMPLATES, type TemplatePayload } from "./templates";
import { otpSmsText } from "./otp-sms";

export const NOTIFICATIONS_QUEUE = "notifications";

export interface NotifyInput {
  event: NotificationEvent;
  /** Client concerné : ses coordonnées et ses utilisateurs reçoivent les canaux client. */
  clientId?: string | null;
  /** Destinataires explicites (ex. un compte HOMNET), à la place du client. */
  userIds?: string[];
  payload: TemplatePayload;
  /** Restreint les canaux par défaut de l'événement. */
  channels?: NotificationChannel[];
  /** Contrôle de fréquence : un seul envoi par clé sur la fenêtre (ex. `camera:<id>`). */
  dedupeKey?: string;
  dedupeWindowSeconds?: number;
}

interface DeliveryJob {
  notificationId: string;
}

export interface OtpDeliveryResult {
  channel: OtpChannel;
  fellBackToSms: boolean;
}

/**
 * Service de notifications multi-canal (NOT-01) : e-mail, WhatsApp, SMS, portail et console.
 * Chaque envoi est historisé dans `notifications` (date, destinataire, objet, état). Les messages
 * contenant un secret (OTP, lien de réinitialisation) sont envoyés immédiatement et historisés
 * avec un corps masqué : le secret n'est jamais écrit en base ni dans la file Redis.
 */
@Injectable()
export class NotificationsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationsService.name);
  private queue: Queue<DeliveryJob> | null = null;
  private worker: Worker<DeliveryJob> | null = null;
  private connection: Redis | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly email: EmailProvider,
    @Inject(WHATSAPP_PROVIDER) private readonly whatsapp: MessagingProvider,
    @Inject(SMS_PROVIDER) private readonly sms: MessagingProvider,
    private readonly settings: PlatformSettingsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onModuleInit(): void {
    if (this.config.NODE_ENV === "test") return; // les tests livrent de façon synchrone
    this.connection = new Redis(this.config.REDIS_URL, { maxRetriesPerRequest: null });
    this.queue = new Queue<DeliveryJob>(NOTIFICATIONS_QUEUE, { connection: this.connection });
    if (this.config.NOTIFICATIONS_WORKER_INLINE) {
      this.worker = new Worker<DeliveryJob>(
        NOTIFICATIONS_QUEUE,
        (job) => this.deliver(job.data.notificationId),
        {
          connection: this.connection,
          concurrency: 5,
        },
      );
      this.worker.on("failed", (job, error) =>
        this.logger.warn(
          JSON.stringify({
            msg: "Notification delivery failed",
            jobId: job?.id,
            error: error.message,
          }),
        ),
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
    await this.queue?.close();
    await this.connection?.quit();
  }

  // -------------------------------------------------------------------------
  // Événements du §14 (NOT-02)
  // -------------------------------------------------------------------------

  async notify(input: NotifyInput): Promise<Notification[]> {
    const template = EVENT_TEMPLATES[input.event];
    if (input.dedupeKey) {
      const key = `notif:dedupe:${input.event}:${input.dedupeKey}`;
      const fresh = await this.redis.client.set(
        key,
        "1",
        "EX",
        input.dedupeWindowSeconds ?? 1800,
        "NX",
      );
      if (fresh !== "OK") return [];
    }

    const { subject, text } = template.render(input.payload);
    const allowed = (channel: NotificationChannel) =>
      !input.channels || input.channels.includes(channel);
    const rows: Prisma.NotificationCreateManyInput[] = [];

    if (input.userIds?.length) {
      const users = await this.prisma.user.findMany({
        where: { id: { in: input.userIds }, status: "ACTIVE" },
      });
      for (const user of users) {
        for (const channel of template.clientChannels.filter(allowed)) {
          const recipient =
            channel === "EMAIL" ? user.email : channel === "PORTAL" ? null : user.phone;
          if (channel !== "PORTAL" && !recipient) continue;
          rows.push({
            event: input.event,
            channel,
            recipient,
            userId: user.id,
            clientId: user.clientId,
            subject,
            body: text,
          });
        }
      }
    } else if (input.clientId) {
      const client = await this.prisma.client.findUnique({
        where: { id: input.clientId },
        include: { users: { where: { status: "ACTIVE" }, select: { id: true } } },
      });
      if (client) {
        for (const channel of template.clientChannels.filter(allowed)) {
          if (channel === "PORTAL") {
            for (const user of client.users) {
              rows.push({
                event: input.event,
                channel,
                userId: user.id,
                clientId: client.id,
                subject,
                body: text,
              });
            }
          } else {
            const recipient = channel === "EMAIL" ? client.email : client.phone;
            rows.push({
              event: input.event,
              channel,
              recipient,
              clientId: client.id,
              subject,
              body: text,
            });
          }
        }
      }
    }

    if (template.console && allowed("CONSOLE")) {
      rows.push({
        event: input.event,
        channel: "CONSOLE",
        clientId: input.clientId ?? null,
        subject,
        body: text,
      });
    }
    if (rows.length === 0) return [];

    const created = await this.prisma.notification.createManyAndReturn({
      data: rows.map((r) =>
        r.channel === "PORTAL" || r.channel === "CONSOLE"
          ? { ...r, status: "SENT", sentAt: new Date() }
          : r,
      ),
    });

    for (const row of created.filter((r) => r.status === "PENDING")) {
      await this.enqueue(row.id);
    }
    return created;
  }

  /** Envoi immédiat d'un message contenant un secret. Le corps historisé est `storedBody`. */
  async sendSensitive(input: {
    event: NotificationEvent;
    channel: "EMAIL" | "WHATSAPP" | "SMS";
    recipient: string;
    userId?: string | null;
    clientId?: string | null;
    payload: TemplatePayload;
    redactedPayload: TemplatePayload;
  }): Promise<{ ok: boolean; channel: "EMAIL" | "WHATSAPP" | "SMS" }> {
    const template = EVENT_TEMPLATES[input.event];
    const real = template.render(input.payload);
    const stored = template.render(input.redactedPayload);
    const row = await this.prisma.notification.create({
      data: {
        event: input.event,
        channel: input.channel,
        recipient: input.recipient,
        userId: input.userId ?? null,
        clientId: input.clientId ?? null,
        subject: stored.subject,
        body: stored.text,
      },
    });
    const ok = await this.sendNow(row, real.subject, real.text);
    if (!ok && input.channel === "WHATSAPP") {
      // Secours SMS, comme pour l'OTP.
      const fallback = await this.prisma.notification.create({
        data: { ...pickRow(row), channel: "SMS" },
      });
      return { ok: await this.sendNow(fallback, real.subject, real.text), channel: "SMS" };
    }
    return { ok, channel: input.channel };
  }

  // -------------------------------------------------------------------------
  // OTP (IAM-05, IAM-09) : WhatsApp en principal, SMS en secours automatique.
  // -------------------------------------------------------------------------

  async sendOtp(input: {
    phone: string;
    code: string;
    preferred: OtpChannel;
    purpose: "login" | "password_reset";
    ttlMinutes: number;
    userId?: string | null;
    clientId?: string | null;
  }): Promise<OtpDeliveryResult> {
    const what = input.purpose === "login" ? "de connexion" : "de réinitialisation";
    const brand = await this.settings.getString("platform.name", "Camera FTP");
    const [waEnabled, smsFallbackEnabled] = await Promise.all([
      this.settings.getBoolean("notifications.otp_whatsapp_enabled", true),
      this.settings.getBoolean("notifications.otp_sms_fallback_enabled", true),
    ]);
    const text = `${brand} : votre code ${what} est ${input.code}. Il est valable ${input.ttlMinutes} minutes. Ne le communiquez à personne, HOMNET ne vous le demandera jamais.`;
    // Texte SMS imposé par HOMNET (modèle validé auprès de Techsoft le 18/12/2026).
    const smsText = otpSmsText(input.code, input.purpose, brand);
    const masked = `${brand} : code ${what} [masqué], valable ${input.ttlMinutes} minutes.`;
    const subject = input.purpose === "login" ? "Code de vérification" : "Code de réinitialisation";
    const event = input.purpose === "login" ? "otp.login" : "otp.password_reset";
    const base = {
      event,
      recipient: input.phone,
      userId: input.userId ?? null,
      clientId: input.clientId ?? null,
      subject,
      body: masked,
    };

    // Réglages console : WhatsApp peut être coupé, le repli SMS est un réglage à part.
    // Un SMS explicitement demandé (renvoi « par SMS ») reste possible même repli coupé.
    if (input.preferred === "WHATSAPP" && waEnabled) {
      const row = await this.prisma.notification.create({ data: { ...base, channel: "WHATSAPP" } });
      if (await this.sendNow(row, subject, text))
        return { channel: "WHATSAPP", fellBackToSms: false };
    }
    if (input.preferred === "SMS" || smsFallbackEnabled) {
      const smsRow = await this.prisma.notification.create({ data: { ...base, channel: "SMS" } });
      if (await this.sendNow(smsRow, subject, smsText)) {
        return { channel: "SMS", fellBackToSms: input.preferred === "WHATSAPP" };
      }
    }
    throw new MessagingError(
      "otp",
      "Aucun canal OTP disponible : WhatsApp désactivé ou en échec et repli SMS désactivé.",
    );
  }

  // -------------------------------------------------------------------------
  // Portail et console
  // -------------------------------------------------------------------------

  /** Notifications du portail d'un utilisateur client ; `unreadOnly` : non lues seulement. */
  async listPortal(
    userId: string,
    page: number,
    limit: number,
    unreadOnly = false,
  ): Promise<Paginated<PortalNotification> & { unread: number }> {
    return this.listScope({ userId, channel: "PORTAL" }, page, limit, unreadOnly);
  }

  /** Notifications de la console HOMNET, partagées par le support et les administrateurs. */
  async listConsole(
    page: number,
    limit: number,
    unreadOnly = false,
  ): Promise<Paginated<PortalNotification> & { unread: number }> {
    return this.listScope({ channel: "CONSOLE" }, page, limit, unreadOnly);
  }

  /** Marque comme lues toutes les notifications non lues du portail (les siennes) ou de la console. */
  async markAllRead(scope: { userId: string; staff: boolean }): Promise<number> {
    const result = await this.prisma.notification.updateMany({
      where: {
        readAt: null,
        dismissedAt: null,
        ...(scope.staff
          ? { channel: "CONSOLE" as const }
          : { channel: "PORTAL" as const, userId: scope.userId }),
      },
      data: { readAt: new Date(), status: "READ" },
    });
    return result.count;
  }

  private async listScope(
    scope: Prisma.NotificationWhereInput,
    page: number,
    limit: number,
    unreadOnly: boolean,
  ): Promise<Paginated<PortalNotification> & { unread: number }> {
    // Les notifications supprimées par le destinataire restent dans l'historique des envois.
    scope = { ...scope, dismissedAt: null };
    const where: Prisma.NotificationWhereInput = unreadOnly ? { ...scope, readAt: null } : scope;
    const [total, unread, rows] = await this.prisma.$transaction([
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({ where: { ...scope, readAt: null } }),
      this.prisma.notification.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return { items: rows.map(toPortal), total, unread, page, limit };
  }

  /** Marque comme lue une notification du portail (la sienne) ou de la console (staff). */
  async markRead(id: string, scope: { userId: string; staff: boolean }): Promise<boolean> {
    const result = await this.prisma.notification.updateMany({
      where: {
        id,
        readAt: null,
        dismissedAt: null,
        OR: [
          { channel: "PORTAL", userId: scope.userId },
          ...(scope.staff ? [{ channel: "CONSOLE" as const }] : []),
        ],
      },
      data: { readAt: new Date(), status: "READ" },
    });
    return result.count === 1;
  }

  /**
   * Supprime une notification de la cloche et de la page : la sienne au portail, ou une
   * notification de la console (partagée par le support et les administrateurs). La ligne reste
   * dans l'historique des envois (NOT-02).
   */
  async dismiss(id: string, scope: { userId: string; staff: boolean }): Promise<boolean> {
    const result = await this.prisma.notification.updateMany({
      where: { id, dismissedAt: null, ...this.ownScope(scope) },
      data: { dismissedAt: new Date() },
    });
    return result.count === 1;
  }

  /** Supprime toutes les notifications affichées (portail : les siennes ; console : toutes). */
  async dismissAll(scope: { userId: string; staff: boolean }): Promise<number> {
    const result = await this.prisma.notification.updateMany({
      where: { dismissedAt: null, ...this.ownScope(scope) },
      data: { dismissedAt: new Date() },
    });
    return result.count;
  }

  private ownScope(scope: { userId: string; staff: boolean }): Prisma.NotificationWhereInput {
    return scope.staff ? { channel: "CONSOLE" } : { channel: "PORTAL", userId: scope.userId };
  }

  /** Historique complet des envois, pour la console (contrôle des envois, support). */
  async history(filter: {
    clientId?: string;
    event?: string;
    status?: string;
    page: number;
    limit: number;
  }) {
    const where: Prisma.NotificationWhereInput = {
      clientId: filter.clientId,
      event: filter.event ? { startsWith: filter.event } : undefined,
      status: filter.status as Prisma.NotificationWhereInput["status"],
    };
    const [total, items] = await this.prisma.$transaction([
      this.prisma.notification.count({ where }),
      this.prisma.notification.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (filter.page - 1) * filter.limit,
        take: filter.limit,
        select: {
          id: true,
          event: true,
          channel: true,
          status: true,
          recipient: true,
          clientId: true,
          subject: true,
          provider: true,
          error: true,
          attempts: true,
          createdAt: true,
          sentAt: true,
        },
      }),
    ]);
    return {
      items: items.map((n) => ({ ...n, recipient: maskRecipient(n.recipient) })),
      total,
      page: filter.page,
      limit: filter.limit,
    };
  }

  // -------------------------------------------------------------------------
  // Livraison
  // -------------------------------------------------------------------------

  /** Exécuté par la file BullMQ (ou directement en test). */
  async deliver(notificationId: string): Promise<void> {
    const row = await this.prisma.notification.findUnique({ where: { id: notificationId } });
    if (!row || row.status !== "PENDING") return;
    const ok = await this.sendNow(row, row.subject, row.body);
    if (!ok && row.channel === "WHATSAPP" && row.recipient) {
      const fallback = await this.prisma.notification.create({
        data: { ...pickRow(row), channel: "SMS" },
      });
      await this.sendNow(fallback, fallback.subject, fallback.body);
    }
  }

  private async enqueue(notificationId: string): Promise<void> {
    if (!this.queue) {
      await this.deliver(notificationId);
      return;
    }
    await this.queue.add(
      "deliver",
      { notificationId },
      {
        attempts: 3,
        backoff: { type: "exponential", delay: 30_000 },
        removeOnComplete: 1000,
        removeOnFail: 5000,
      },
    );
  }

  private async sendNow(row: Notification, subject: string, text: string): Promise<boolean> {
    const provider =
      row.channel === "EMAIL"
        ? this.email
        : row.channel === "WHATSAPP"
          ? this.whatsapp
          : row.channel === "SMS"
            ? this.sms
            : null;
    if (!provider || !row.recipient) return false;
    try {
      const result =
        provider === this.email
          ? await this.email.send(row.recipient, subject, text)
          : await (provider as MessagingProvider).send(row.recipient, text);
      await this.prisma.notification.update({
        where: { id: row.id },
        data: {
          status: "SENT",
          sentAt: new Date(),
          provider: provider.name,
          providerMessageId: result.messageId,
          attempts: { increment: 1 },
        },
      });
      return true;
    } catch (error) {
      const message = (error as Error).message.slice(0, 500);
      this.logger.warn(
        JSON.stringify({
          msg: "Notification send failed",
          id: row.id,
          channel: row.channel,
          error: message,
        }),
      );
      await this.prisma.notification.update({
        where: { id: row.id },
        data: {
          status: "FAILED",
          provider: provider.name,
          error: message,
          attempts: { increment: 1 },
        },
      });
      return false;
    }
  }
}

function pickRow(row: Notification): Prisma.NotificationUncheckedCreateInput {
  return {
    event: row.event,
    recipient: row.recipient,
    userId: row.userId,
    clientId: row.clientId,
    subject: row.subject,
    body: row.body,
    channel: row.channel,
  };
}

function toPortal(row: Notification): PortalNotification {
  return {
    id: row.id,
    event: row.event,
    subject: row.subject,
    body: row.body,
    createdAt: row.createdAt.toISOString(),
    readAt: row.readAt?.toISOString() ?? null,
  };
}

export function maskRecipient(recipient: string | null): string | null {
  if (!recipient) return recipient;
  if (recipient.includes("@")) {
    const [name, domain] = recipient.split("@");
    return `${(name ?? "").slice(0, 2)}•••@${domain ?? ""}`;
  }
  return maskPhone(recipient);
}

/** +237699123442 -> +237 6•• •• •• 42 (format des maquettes). */
export function maskPhone(phone: string): string {
  const match = /^\+(\d{3})(\d)(\d*)(\d{2})$/.exec(phone);
  if (!match) return `${phone.slice(0, 4)}•••${phone.slice(-2)}`;
  return `+${match[1]} ${match[2]}•• •• •• ${match[4]}`;
}
