import { z } from "zod";
import { sortSchema } from "./sorting";

/** Profils du §3. Le profil « Installateur » est exclu de cette version (décision HOMNET). */
export const USER_ROLES = ["SUPER_ADMIN", "ADMIN", "SUPPORT", "CLIENT"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const STAFF_ROLES: readonly UserRole[] = ["SUPER_ADMIN", "ADMIN", "SUPPORT"];

export const ROLE_LABELS: Record<UserRole, string> = {
  SUPER_ADMIN: "Super-administrateur",
  ADMIN: "Administrateur",
  SUPPORT: "Opérateur support",
  CLIENT: "Client",
};

/**
 * Permissions élémentaires. Les routes déclarent la permission dont elles ont besoin, jamais un
 * rôle : le moindre privilège se règle ici, en un seul endroit (IAM-01, §12.1).
 */
export const PERMISSIONS = [
  "staff.manage",
  "clients.read",
  "clients.create",
  "clients.update",
  "clients.disable",
  "clients.terminate",
  "clients.reset_credentials",
  "cameras.read",
  "cameras.manage",
  "audit.read",
  "audit.export",
  "notifications.console",
  "settings.manage",
  "archives.manage",
  "exports.validate",
  "portal.access",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ADMIN_PERMISSIONS: Permission[] = [
  "clients.read",
  "clients.create",
  "clients.update",
  "clients.disable",
  "clients.terminate",
  "clients.reset_credentials",
  "cameras.read",
  "cameras.manage",
  "audit.read",
  "audit.export",
  "notifications.console",
  "archives.manage",
  "exports.validate",
];

export const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  SUPER_ADMIN: [...ADMIN_PERMISSIONS, "staff.manage", "settings.manage"],
  ADMIN: ADMIN_PERMISSIONS,
  // Le support consulte pour aider et traite la récupération de compte (3e niveau de PC-6).
  SUPPORT: [
    "clients.read",
    "clients.reset_credentials",
    "cameras.read",
    "audit.read",
    "notifications.console",
  ],
  CLIENT: ["portal.access"],
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

// ---------------------------------------------------------------------------
// Mot de passe : 8 caractères minimum, majuscule, minuscule, chiffre et symbole.
// ---------------------------------------------------------------------------

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

export const PASSWORD_RULES = [
  {
    id: "length",
    label: `Au moins ${PASSWORD_MIN_LENGTH} caractères`,
    test: (v: string) => v.length >= PASSWORD_MIN_LENGTH,
  },
  { id: "upper", label: "Une majuscule", test: (v: string) => /\p{Lu}/u.test(v) },
  { id: "lower", label: "Une minuscule", test: (v: string) => /\p{Ll}/u.test(v) },
  { id: "digit", label: "Un chiffre", test: (v: string) => /\d/.test(v) },
  {
    id: "symbol",
    label: "Un symbole (ex. ! ? @ # $)",
    test: (v: string) => /[^\p{L}\d\s]/u.test(v),
  },
] as const;

export const passwordSchema = z
  .string()
  .max(
    PASSWORD_MAX_LENGTH,
    `Le mot de passe ne doit pas dépasser ${PASSWORD_MAX_LENGTH} caractères.`,
  )
  .superRefine((value, ctx) => {
    const missing = PASSWORD_RULES.filter((rule) => !rule.test(value)).map((rule) =>
      rule.label.toLowerCase(),
    );
    if (missing.length > 0) {
      ctx.addIssue({
        code: "custom",
        message: `Mot de passe trop faible : il manque ${missing.join(", ")}.`,
      });
    }
  });

// ---------------------------------------------------------------------------
// Formats communs
// ---------------------------------------------------------------------------

/** Login : 3 à 40 caractères, minuscules, chiffres, point, tiret et tiret bas. */
export const loginSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^[a-z0-9][a-z0-9._-]{2,39}$/,
    "Identifiant invalide : 3 à 40 caractères parmi a-z, 0-9, « . », « - » et « _ ».",
  );

/** Numéro international E.164, espaces tolérés à la saisie (indicatif obligatoire, §5.1). */
export const phoneSchema = z
  .string()
  .transform((v) => v.replace(/[\s.()-]/g, ""))
  .pipe(
    z
      .string()
      .regex(
        /^\+[1-9]\d{7,14}$/,
        "Numéro invalide : indicatif international requis (ex. +237 6 99 12 34 56).",
      ),
  );

export const emailSchema = z.email("Adresse e-mail invalide.").trim().toLowerCase();

// ---------------------------------------------------------------------------
// Authentification
// ---------------------------------------------------------------------------

export const OTP_CHANNELS = ["WHATSAPP", "SMS"] as const;
export type OtpChannel = (typeof OTP_CHANNELS)[number];

export const loginRequestSchema = z.object({
  login: z.string().trim().toLowerCase().min(1, "Identifiant requis."),
  password: z.string().min(1, "Mot de passe requis.").max(PASSWORD_MAX_LENGTH),
  rememberMe: z.boolean().optional().default(false),
});
export type LoginRequest = z.input<typeof loginRequestSchema>;

export interface OtpChallengeResponse {
  challengeId: string;
  channel: OtpChannel;
  /** Numéro masqué : +237 6•• •• •• 42 */
  maskedPhone: string;
  expiresAt: string;
  resendAvailableAt: string;
  attemptsRemaining: number;
  /** Le canal principal a échoué et le code est parti par SMS. */
  fellBackToSms: boolean;
  /** Code en clair, exposé uniquement en développement (providers mock). */
  devCode?: string;
}

export const otpVerifySchema = z.object({
  challengeId: z.uuid(),
  code: z.string().regex(/^\d{6}$/, "Le code comporte 6 chiffres."),
});

export const otpResendSchema = z.object({
  challengeId: z.uuid(),
  channel: z.enum(OTP_CHANNELS).optional(),
});

export interface SessionUser {
  id: string;
  login: string;
  displayName: string;
  role: UserRole;
  permissions: Permission[];
  clientId: string | null;
  clientName: string | null;
  mustChangePassword: boolean;
}

export const passwordForgotSchema = z.object({
  identifier: z.string().trim().toLowerCase().min(1, "Identifiant requis."),
  channel: z.enum(OTP_CHANNELS).optional().default("WHATSAPP"),
});

export const passwordForgotVerifySchema = otpVerifySchema;

export const passwordResetSchema = z.object({
  token: z.string().min(20),
  newPassword: passwordSchema,
});

export const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1, "Mot de passe actuel requis."),
  newPassword: passwordSchema,
});

// ---------------------------------------------------------------------------
// Clients (IAM-02, IAM-03, IAM-06, ABO-04)
// ---------------------------------------------------------------------------

export const CLIENT_STATUSES = ["ACTIVE", "DEACTIVATED", "TERMINATING", "TERMINATED"] as const;
export type ClientStatus = (typeof CLIENT_STATUSES)[number];

export const CLIENT_STATUS_LABELS: Record<ClientStatus, string> = {
  ACTIVE: "Actif",
  DEACTIVATED: "Désactivé",
  TERMINATING: "Résiliation",
  TERMINATED: "Résilié",
};

/**
 * Conditions d'une période d'abonnement, réglées par l'administrateur à l'attribution et au
 * renouvellement. Champ absent = valeur par défaut : début aujourd'hui, durée de l'offre,
 * montant non renseigné. `durationDays: null` = sans échéance.
 */
export const subscriptionTermsSchema = z.object({
  /** Jour de début (AAAA-MM-JJ, heure de Douala). */
  startsOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date invalide.")
    .optional(),
  durationDays: z
    .number("Durée invalide.")
    .int("Nombre de jours entier.")
    .min(1, "Au moins 1 jour.")
    .max(3650, "10 ans au plus.")
    .nullable()
    .optional(),
  /** Montant convenu pour la période, en francs CFA (XAF). */
  priceAmount: z
    .number("Montant invalide.")
    .int("Montant sans décimales.")
    .min(0, "Montant positif.")
    .max(1_000_000_000, "Montant trop élevé.")
    .nullable()
    .optional(),
});
export type SubscriptionTermsInput = z.input<typeof subscriptionTermsSchema>;

/** Devise des abonnements : franc CFA d'Afrique centrale (ISO 4217 XAF), affiché « FCFA ». */
export const SUBSCRIPTION_CURRENCY = "XAF";

const clientFieldsSchema = z.object({
  companyName: z.string().trim().min(2, "Raison sociale requise.").max(150),
  contactName: z.string().trim().max(120).optional(),
  email: emailSchema,
  phone: phoneSchema,
  login: loginSchema,
  address: z.string().trim().max(255).optional(),
  adminComment: z.string().trim().max(1000).optional(),
  /** Offre attribuée dès la création (maquette « Nouveau client », §13.2). */
  planId: z.uuid("Choisissez une offre."),
});

/** Création : offre attribuée dès la création (maquette « Nouveau client », §13.2). */
export const clientCreateSchema = clientFieldsSchema
  .extend({ planId: z.uuid("Choisissez une offre.") })
  .extend(subscriptionTermsSchema.shape);
export type ClientCreateInput = z.input<typeof clientCreateSchema>;

export const clientUpdateSchema = clientFieldsSchema.omit({ login: true }).partial();
export type ClientUpdateInput = z.input<typeof clientUpdateSchema>;

export const clientDisableSchema = z.object({
  reason: z.string().trim().min(3, "Motif requis.").max(500),
});

export const RESET_METHODS = ["LINK", "TEMPORARY_PASSWORD"] as const;
export type ResetMethod = (typeof RESET_METHODS)[number];

export const RESET_REASONS = [
  "Téléphone perdu ou volé",
  "Changement de numéro",
  "Mot de passe oublié",
  "Suspicion de compromission",
  "Autre",
] as const;

export const adminPasswordResetSchema = z.object({
  method: z.enum(RESET_METHODS),
  reason: z.enum(RESET_REASONS),
  identityVerified: z.literal(true, "Confirmez avoir vérifié l'identité du client."),
  newPhone: phoneSchema.optional(),
  newEmail: emailSchema.optional(),
});
export type AdminPasswordResetInput = z.input<typeof adminPasswordResetSchema>;

export interface AdminPasswordResetResult {
  method: ResetMethod;
  login: string;
  sentByWhatsApp: string | null;
  sentByEmail: string | null;
  expiresAt: string | null;
  /** Affiché une seule fois, uniquement pour la méthode TEMPORARY_PASSWORD. */
  temporaryPassword: string | null;
  sessionsClosed: number;
  auditReference: string;
}

export const terminationSchema = z.object({
  reason: z.string().trim().min(3, "Motif requis.").max(500),
});

// ---------------------------------------------------------------------------
// Pagination
// ---------------------------------------------------------------------------

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

// ---------------------------------------------------------------------------
// Équipe HOMNET (IAM-01)
// ---------------------------------------------------------------------------

export const STAFF_ROLE_VALUES = ["SUPER_ADMIN", "ADMIN", "SUPPORT"] as const;

export const staffCreateSchema = z.object({
  displayName: z.string().trim().min(2, "Nom requis.").max(120),
  login: loginSchema,
  email: emailSchema,
  phone: phoneSchema,
  role: z.enum(STAFF_ROLE_VALUES),
});
export type StaffCreateInput = z.input<typeof staffCreateSchema>;

export const staffUpdateSchema = z.object({
  displayName: z.string().trim().min(2).max(120).optional(),
  email: emailSchema.optional(),
  phone: phoneSchema.optional(),
  role: z.enum(STAFF_ROLE_VALUES).optional(),
});
export type StaffUpdateInput = z.input<typeof staffUpdateSchema>;

export interface StaffMember {
  id: string;
  login: string;
  displayName: string;
  email: string | null;
  phone: string | null;
  role: UserRole;
  status: "ACTIVE" | "DISABLED";
  lastLoginAt: string | null;
  createdAt: string;
}

export const CLIENT_SORT_FIELDS = [
  "code",
  "name",
  "contactName",
  "login",
  "status",
  "createdAt",
] as const;
export type ClientSortField = (typeof CLIENT_SORT_FIELDS)[number];

export const clientListQuerySchema = paginationSchema
  .extend({
    search: z.string().trim().max(100).optional(),
    status: z.enum(CLIENT_STATUSES).optional(),
  })
  .extend(sortSchema(CLIENT_SORT_FIELDS, { sort: "code", order: "asc" }).shape);
export type ClientListQuery = z.input<typeof clientListQuerySchema>;

export interface ClientSummary {
  id: string;
  code: string;
  login: string;
  companyName: string;
  contactName: string | null;
  email: string;
  phone: string;
  status: ClientStatus;
  accessEndsAt: string | null;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Abonnement d'un client (§13.2 états, §13.3 changements historisés)
// ---------------------------------------------------------------------------

export const SUBSCRIPTION_STATUSES = [
  "ACTIVE",
  "GRACE_PERIOD",
  "EXPIRED",
  "SUSPENDED",
  "TERMINATED",
] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export const SUBSCRIPTION_STATUS_LABELS: Record<SubscriptionStatus, string> = {
  ACTIVE: "Actif",
  GRACE_PERIOD: "Période de grâce",
  EXPIRED: "Expiré",
  SUSPENDED: "Suspendu",
  TERMINATED: "Résilié",
};

/**
 * Nature d'une ligne d'historique, déduite des offres d'origine et d'arrivée : sans offre
 * d'origine = attribution ; même offre = renouvellement ; offre différente = changement.
 */
export type SubscriptionEventKind = "ASSIGNED" | "RENEWED" | "CHANGED";

export const SUBSCRIPTION_EVENT_LABELS: Record<SubscriptionEventKind, string> = {
  ASSIGNED: "Attribution",
  RENEWED: "Renouvellement",
  CHANGED: "Changement d'offre",
};

export interface SubscriptionHistoryEntry {
  id: string;
  kind: SubscriptionEventKind;
  fromPlanName: string | null;
  toPlanName: string;
  effectiveAt: string;
  /** Échéance de la période ouverte ou conservée par l'opération ; null = sans échéance. */
  periodEndsAt: string | null;
  /** Montant convenu lors de l'opération, en francs CFA ; null = non renseigné. */
  priceAmount: number | null;
  reason: string | null;
  changedBy: string | null;
}

export interface ClientSubscription {
  id: string;
  planId: string;
  planCode: string;
  planName: string;
  status: SubscriptionStatus;
  startsAt: string;
  /** Fin de la période en cours ; null = sans échéance (offre sur devis). */
  endsAt: string | null;
  /** La période en cours est terminée (échéance passée ou statut expiré / en grâce). */
  ended: boolean;
  /** Fin de la période de grâce (statut GRACE_PERIOD) ; au-delà, l'abonnement expire. */
  graceEndsAt: string | null;
  /** Montant convenu pour la période en cours ; null = non renseigné. */
  priceAmount: number | null;
  currency: string;
  history: SubscriptionHistoryEntry[];
}

/**
 * Rappels d'échéance envoyés au client, en jours avant la fin de la période (§14 « Expiration
 * prochaine de l'abonnement »). Un seul rappel par seuil et par période.
 */
export const SUBSCRIPTION_EXPIRY_NOTICE_DAYS = [30, 7] as const;

/** Suspension par HOMNET (§13.2) : droits payants bloqués jusqu'à la reprise, motif obligatoire. */
export const subscriptionSuspendSchema = z.object({
  reason: z.string().trim().min(3, "Motif requis.").max(500),
});
export type SubscriptionSuspendInput = z.input<typeof subscriptionSuspendSchema>;

export const subscriptionAssignSchema = subscriptionTermsSchema.extend({
  planId: z.uuid("Choisissez une offre."),
});
export type SubscriptionAssignInput = z.input<typeof subscriptionAssignSchema>;

/**
 * Renouvellement : avant l'échéance, prolonge la même offre d'une période ; après l'échéance,
 * ouvre une nouvelle période, avec la même offre ou une autre.
 */
export const subscriptionRenewSchema = subscriptionTermsSchema.extend({
  planId: z.uuid("Choisissez une offre."),
});
export type SubscriptionRenewInput = z.input<typeof subscriptionRenewSchema>;

/** Changement d'offre en cours de période : effet immédiat, échéance conservée, motif obligatoire. */
export const subscriptionChangeSchema = z.object({
  planId: z.uuid("Choisissez une offre."),
  reason: z.string().trim().min(3, "Motif requis.").max(500),
  /** Nouveau montant convenu ; absent = montant inchangé. */
  priceAmount: subscriptionTermsSchema.shape.priceAmount,
});
export type SubscriptionChangeInput = z.input<typeof subscriptionChangeSchema>;

export interface ClientDetail extends ClientSummary {
  address: string | null;
  adminComment: string | null;
  disabledAt: string | null;
  disabledReason: string | null;
  terminationRequestedAt: string | null;
  terminationReason: string | null;
  exportEndsAt: string | null;
  terminatedAt: string | null;
  storagePrefix: string;
  account: {
    userId: string;
    login: string;
    lastLoginAt: string | null;
    otpChannel: OtpChannel | null;
    failedLogins24h: number;
    passwordChangedAt: string | null;
    mustChangePassword: boolean;
    activationPending: boolean;
  } | null;
  /** Abonnement en cours (non résilié), ou null si aucune offre n'est attribuée. */
  subscription: ClientSubscription | null;
}

export interface ClientCreated extends ClientDetail {
  activation: { sentByWhatsApp: boolean; sentByEmail: boolean; expiresAt: string };
}

/** Vue du client sur son propre compte (portail). */
export interface MyAccount {
  companyName: string;
  login: string;
  status: ClientStatus;
  terminationRequestedAt: string | null;
  accessEndsAt: string | null;
  canCancelTermination: boolean;
}
