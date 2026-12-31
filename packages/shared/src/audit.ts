import { z } from "zod";
import { sortSchema } from "./sorting";

export const AUDIT_CATEGORIES = ["SECURITY", "DATA", "CONFIGURATION"] as const;
export type AuditCategory = (typeof AUDIT_CATEGORIES)[number];

export const AUDIT_CATEGORY_LABELS: Record<AuditCategory, string> = {
  SECURITY: "Sécurité",
  DATA: "Données",
  CONFIGURATION: "Configuration",
};

/**
 * Catalogue des actions auditées (§15.3, docs/security.md §9). Chaque module ajoute ses actions
 * ici pour que le journal et ses libellés restent cohérents d'un bout à l'autre.
 */
export const AUDIT_ACTIONS = {
  // Authentification
  "auth.login.password_ok": { label: "Mot de passe validé", category: "SECURITY" },
  "auth.login.failed": { label: "Échec de connexion", category: "SECURITY" },
  "auth.login.blocked": { label: "Connexion bloquée (trop de tentatives)", category: "SECURITY" },
  "auth.otp.sent": { label: "Code OTP envoyé", category: "SECURITY" },
  "auth.otp.fallback_sms": { label: "Code OTP envoyé par SMS (secours)", category: "SECURITY" },
  "auth.otp.send_failed": { label: "Échec d'envoi du code OTP", category: "SECURITY" },
  "auth.otp.failed": { label: "Code OTP incorrect", category: "SECURITY" },
  "auth.otp.exhausted": { label: "Code OTP épuisé (5 tentatives)", category: "SECURITY" },
  "auth.login.success": { label: "Connexion réussie", category: "SECURITY" },
  "auth.logout": { label: "Déconnexion", category: "SECURITY" },
  "auth.refresh.reuse_detected": {
    label: "Réutilisation de session détectée",
    category: "SECURITY",
  },
  "auth.password.forgot_requested": {
    label: "Demande de mot de passe oublié",
    category: "SECURITY",
  },
  "auth.password.forgot_code_failed": {
    label: "Code de réinitialisation incorrect",
    category: "SECURITY",
  },
  "auth.password.reset": { label: "Mot de passe réinitialisé", category: "SECURITY" },
  "auth.password.changed": { label: "Mot de passe modifié", category: "SECURITY" },
  "auth.password.admin_reset_link": {
    label: "Lien de réinitialisation envoyé",
    category: "SECURITY",
  },
  "auth.password.admin_temporary": {
    label: "Mot de passe temporaire généré",
    category: "SECURITY",
  },
  // Comptes
  "client.created": { label: "Création de client", category: "DATA" },
  "client.updated": { label: "Modification de client", category: "DATA" },
  "client.contact_changed": { label: "Changement de coordonnées", category: "SECURITY" },
  "client.disabled": { label: "Désactivation de client", category: "SECURITY" },
  "client.reactivated": { label: "Réactivation de client", category: "SECURITY" },
  "client.termination_requested": { label: "Résiliation demandée", category: "DATA" },
  "client.termination_cancelled": { label: "Résiliation annulée", category: "DATA" },
  "client.terminated": { label: "Accès fermé après résiliation", category: "DATA" },
  "staff.created": { label: "Création d'un compte HOMNET", category: "CONFIGURATION" },
  "staff.role_changed": { label: "Modification de droits", category: "CONFIGURATION" },
  "staff.disabled": { label: "Désactivation d'un compte HOMNET", category: "CONFIGURATION" },
  "staff.reactivated": { label: "Réactivation d'un compte HOMNET", category: "CONFIGURATION" },
  // Caméras (§6.4)
  "camera.ownership_transferred": { label: "Transfert de propriété de caméra", category: "DATA" },
  "camera.former_images_purged": {
    label: "Suppression des images d'avant transfert (J+30)",
    category: "DATA",
  },
  "reception.quarantine_purged": { label: "Purge de la quarantaine", category: "DATA" },
  // Conservation (§10)
  "retention.stage_changed": { label: "Changement d'étape de conservation", category: "DATA" },
  "retention.folder_compressed": { label: "Compression d'un dossier", category: "DATA" },
  "retention.folder_deleted": { label: "Suppression définitive d'un dossier", category: "DATA" },
  // Abonnements (§13.2, §13.3)
  "subscription.assigned": { label: "Attribution d'une offre", category: "DATA" },
  "subscription.renewed": { label: "Renouvellement d'abonnement", category: "DATA" },
  "subscription.changed": { label: "Changement d'offre", category: "DATA" },
  "subscription.suspended": { label: "Suspension d'abonnement", category: "DATA" },
  "subscription.resumed": { label: "Reprise d'abonnement", category: "DATA" },
  "subscription.grace_started": { label: "Abonnement en période de grâce", category: "DATA" },
  "subscription.expired": { label: "Expiration d'abonnement", category: "DATA" },
  // Accès aux fichiers (IAM-08)
  "file.link_issued": { label: "Lien de téléchargement émis", category: "DATA" },
  "camera.created": { label: "Caméra ajoutée", category: "CONFIGURATION" },
  "camera.updated": { label: "Caméra modifiée", category: "CONFIGURATION" },
  "camera.status_changed": { label: "Changement d'état d'une caméra", category: "CONFIGURATION" },
  "camera.transfer_password_reset": {
    label: "Mot de passe FTP de caméra renouvelé",
    category: "SECURITY",
  },
  "video.requested": { label: "Génération de vidéo timelapse demandée", category: "DATA" },
  "video.deleted": { label: "Vidéo timelapse supprimée", category: "DATA" },
  "archive.folder.hide": { label: "Dossier masqué au client", category: "DATA" },
  "archive.folder.show": { label: "Dossier de nouveau visible", category: "DATA" },
  "archive.folder.archive": { label: "Dossier archivé", category: "DATA" },
  "archive.folder.restore": { label: "Dossier restauré", category: "DATA" },
  "file.download": { label: "Téléchargement", category: "DATA" },
  "file.access_denied": { label: "Accès refusé à un fichier", category: "SECURITY" },
  "file.links_revoked": { label: "Liens de téléchargement révoqués", category: "SECURITY" },
  "export.requested": { label: "Demande d'export d'images", category: "DATA" },
  "export.created": { label: "Export créé par HOMNET", category: "DATA" },
  "export.approved": { label: "Demande d'export validée", category: "DATA" },
  "export.rejected": { label: "Demande d'export refusée", category: "DATA" },
  "export.generated": { label: "Archive d'export générée", category: "DATA" },
  "export.failed": { label: "Échec de génération d'un export", category: "DATA" },
  "export.expired": { label: "Archive d'export expirée", category: "DATA" },
  "client.images_purged": {
    label: "Suppression des images après résiliation",
    category: "DATA",
  },
  "evidence.protection_requested": { label: "Demande de protection de preuves", category: "DATA" },
  "evidence.renewal_requested": {
    label: "Demande de renouvellement de protection",
    category: "DATA",
  },
  "evidence.validated": { label: "Validation d'une protection de preuves", category: "DATA" },
  "evidence.rejected": { label: "Refus d'une protection de preuves", category: "DATA" },
  "evidence.renewed": { label: "Renouvellement d'une protection de preuves", category: "DATA" },
  "evidence.renewal_rejected": {
    label: "Refus du renouvellement d'une protection",
    category: "DATA",
  },
  "evidence.paid": { label: "Paiement d'une protection enregistré", category: "DATA" },
  "evidence.lifted": { label: "Levée d'une protection de preuves", category: "DATA" },
  "evidence.expired": { label: "Fin d'une protection de preuves", category: "DATA" },
  "audit.exported": { label: "Export du journal d'audit", category: "SECURITY" },
} as const satisfies Record<string, { label: string; category: AuditCategory }>;

export type KnownAuditAction = keyof typeof AUDIT_ACTIONS;

export function auditActionLabel(action: string): string {
  return (AUDIT_ACTIONS as Record<string, { label: string }>)[action]?.label ?? action;
}

/** Colonnes triables du journal d'audit (PH-14). */
export const AUDIT_SORT_FIELDS = ["occurredAt", "actor", "action", "target", "ipAddress"] as const;
export type AuditSortField = (typeof AUDIT_SORT_FIELDS)[number];

export const auditQuerySchema = sortSchema(AUDIT_SORT_FIELDS, {
  sort: "occurredAt",
  order: "desc",
}).extend({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  actorUserId: z.uuid().optional(),
  clientId: z.uuid().optional(),
  action: z.string().max(80).optional(),
  category: z.enum(AUDIT_CATEGORIES).optional(),
  result: z.enum(["SUCCESS", "FAILURE"]).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  search: z.string().trim().max(100).optional(),
});
export type AuditQuery = z.input<typeof auditQuerySchema>;

export interface AuditLogEntry {
  id: string;
  reference: string;
  occurredAt: string;
  actorUserId: string | null;
  actorLabel: string;
  actorRole: string | null;
  action: string;
  actionLabel: string;
  category: AuditCategory;
  result: "SUCCESS" | "FAILURE";
  targetType: string | null;
  targetId: string | null;
  targetLabel: string | null;
  clientId: string | null;
  reason: string | null;
  ip: string | null;
}
