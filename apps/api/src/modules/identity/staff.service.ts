import { Injectable } from "@nestjs/common";
import type { StaffCreateInput, StaffMember, StaffUpdateInput } from "@camera-ftp/shared";
import type { User } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { conflict, notFound, unprocessable } from "../../common/errors";
import type { RequestMeta } from "../../common/request-meta";
import { PrismaService } from "../../database/prisma.service";
import { AuditService } from "../audit/audit.service";
import { NotificationsService } from "../notifications/notifications.service";
import { actorOf, type AuthUser } from "./auth.decorators";
import { ACTIVATION_TTL_HOURS, PasswordResetService } from "./password-reset.service";
import { PasswordService } from "./password.service";
import { SessionStateService } from "./session-state.service";
import { TokenService } from "./token.service";

const STAFF_ROLES = ["SUPER_ADMIN", "ADMIN", "SUPPORT"] as const;

/** Comptes de l'équipe HOMNET, gérés par le super-administrateur (§3, onglet « Équipe HOMNET »). */
@Injectable()
export class StaffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly resets: PasswordResetService,
    private readonly tokens: TokenService,
    private readonly sessions: SessionStateService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  async list(): Promise<StaffMember[]> {
    const users = await this.prisma.user.findMany({
      where: { role: { in: [...STAFF_ROLES] } },
      orderBy: { displayName: "asc" },
    });
    return users.map(toStaff);
  }

  async create(
    actor: AuthUser,
    input: StaffCreateInput & { phone: string; email: string },
    meta: RequestMeta,
  ): Promise<StaffMember> {
    if (await this.prisma.user.findUnique({ where: { login: input.login } })) {
      throw conflict("LOGIN_TAKEN", "Cet identifiant est déjà utilisé.");
    }
    const unusable = await this.passwords.hash(randomBytes(32).toString("base64url"));
    const { user, link } = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          login: input.login,
          displayName: input.displayName,
          email: input.email,
          phone: input.phone,
          role: input.role,
          passwordHash: unusable,
        },
      });
      const activation = await this.resets.createActivationLink(created, tx);
      await this.audit.record(
        {
          action: "staff.created",
          actor: actorOf(actor),
          meta,
          target: { type: "user", id: created.id, label: created.displayName },
          metadata: { role: created.role },
        },
        tx,
      );
      return { user: created, link: activation.link };
    });
    await this.notifications.sendSensitive({
      event: "account.created",
      channel: "EMAIL",
      recipient: input.email,
      userId: user.id,
      payload: {
        companyName: "HOMNET",
        contactName: user.displayName,
        login: user.login,
        link,
        validity: `${ACTIVATION_TTL_HOURS} heures`,
      },
      redactedPayload: {
        companyName: "HOMNET",
        contactName: user.displayName,
        login: user.login,
        link: "[lien masqué]",
        validity: `${ACTIVATION_TTL_HOURS} heures`,
      },
    });
    return toStaff(user);
  }

  async update(
    actor: AuthUser,
    id: string,
    input: StaffUpdateInput,
    meta: RequestMeta,
  ): Promise<StaffMember> {
    const target = await this.findStaff(id);
    if (input.role && input.role !== target.role) {
      if (target.id === actor.id)
        throw unprocessable("SELF_ROLE_CHANGE", "Vous ne pouvez pas modifier votre propre rôle.");
      if (target.role === "SUPER_ADMIN") await this.assertAnotherSuperAdmin(target.id);
    }
    const updated = await this.prisma.user.update({
      where: { id },
      data: {
        displayName: input.displayName,
        email: input.email,
        phone: input.phone,
        role: input.role,
        sessionVersion: input.role ? { increment: 1 } : undefined,
      },
    });
    await this.sessions.invalidate(id);
    if (input.role && input.role !== target.role) {
      await this.audit.record({
        action: "staff.role_changed",
        actor: actorOf(actor),
        meta,
        target: { type: "user", id, label: updated.displayName },
        metadata: { from: target.role, to: input.role },
      });
    }
    return toStaff(updated);
  }

  async setStatus(
    actor: AuthUser,
    id: string,
    active: boolean,
    meta: RequestMeta,
  ): Promise<StaffMember> {
    const target = await this.findStaff(id);
    if (target.id === actor.id)
      throw unprocessable("SELF_DISABLE", "Vous ne pouvez pas désactiver votre propre compte.");
    if (!active && target.role === "SUPER_ADMIN") await this.assertAnotherSuperAdmin(target.id);
    const updated = await this.prisma.$transaction(async (tx) => {
      const u = await tx.user.update({
        where: { id },
        data: { status: active ? "ACTIVE" : "DISABLED", sessionVersion: { increment: 1 } },
      });
      if (!active) await this.tokens.revokeAllForUsers([id], tx);
      return u;
    });
    await this.sessions.invalidate(id);
    await this.audit.record({
      action: active ? "staff.reactivated" : "staff.disabled",
      actor: actorOf(actor),
      meta,
      target: { type: "user", id, label: updated.displayName },
    });
    return toStaff(updated);
  }

  private async findStaff(id: string): Promise<User> {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user || user.role === "CLIENT") throw notFound("USER_NOT_FOUND", "Compte introuvable.");
    return user;
  }

  private async assertAnotherSuperAdmin(excludedId: string): Promise<void> {
    const others = await this.prisma.user.count({
      where: { role: "SUPER_ADMIN", status: "ACTIVE", id: { not: excludedId } },
    });
    if (others === 0)
      throw unprocessable(
        "LAST_SUPER_ADMIN",
        "Il doit rester au moins un super-administrateur actif.",
      );
  }
}

function toStaff(u: User): StaffMember {
  return {
    id: u.id,
    login: u.login,
    displayName: u.displayName,
    email: u.email,
    phone: u.phone,
    role: u.role,
    status: u.status,
    lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
    createdAt: u.createdAt.toISOString(),
  };
}
