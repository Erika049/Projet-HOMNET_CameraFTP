import type { NotificationChannel, NotificationEvent } from "@camera-ftp/shared";

export type TemplatePayload = Record<string, string | number | null | undefined>;

export interface RenderedMessage {
  subject: string;
  text: string;
}

export interface EventTemplate {
  /** Canaux destinés au client concerné. */
  clientChannels: NotificationChannel[];
  /** La console d'administration HOMNET reçoit aussi l'événement. */
  console: boolean;
  render(p: TemplatePayload): RenderedMessage;
}

const v = (value: string | number | null | undefined, fallback = "") =>
  value === null || value === undefined || value === "" ? fallback : String(value);

const SIGNATURE = "\n\nL'équipe Camera FTP · HOMNET";

/**
 * Messages des événements du §14. Rédaction en français, sans image ni pièce jointe sensible
 * (docs/conventions.md §5). Les variables sont fournies par le module qui déclenche l'événement.
 */
export const EVENT_TEMPLATES: Record<NotificationEvent, EventTemplate> = {
  "account.created": {
    clientChannels: ["EMAIL", "WHATSAPP"],
    console: false,
    render: (p) => ({
      subject: "Votre espace Camera FTP est prêt",
      text:
        `Bonjour ${v(p.contactName, v(p.companyName))},\n\n` +
        `Votre espace Camera FTP « ${v(p.companyName)} » a été créé.\n` +
        `Identifiant : ${v(p.login)}\n` +
        `Choisissez votre mot de passe avec ce lien personnel (valable ${v(p.validity)}) :\n${v(p.link)}` +
        SIGNATURE,
    }),
  },
  "account.disabled": {
    clientChannels: ["EMAIL"],
    console: false,
    render: (p) => ({
      subject: "Votre espace Camera FTP est désactivé",
      text:
        `Bonjour,\n\nL'accès à l'espace « ${v(p.companyName)} » a été désactivé et vos caméras ne transmettent plus d'images. ` +
        `Les images déjà reçues restent conservées selon votre offre.\nPour toute question, contactez le support HOMNET.` +
        SIGNATURE,
    }),
  },
  "account.reactivated": {
    clientChannels: ["EMAIL", "PORTAL"],
    console: false,
    render: (p) => ({
      subject: "Votre espace Camera FTP est réactivé",
      text:
        `Bonjour,\n\nL'accès à l'espace « ${v(p.companyName)} » est rétabli. Vos images existantes sont toujours disponibles.` +
        SIGNATURE,
    }),
  },
  "account.password_reset_link": {
    clientChannels: ["WHATSAPP", "EMAIL"],
    console: false,
    render: (p) => ({
      subject: "Réinitialisation de votre mot de passe Camera FTP",
      text:
        `Bonjour,\n\nUn administrateur HOMNET a lancé la réinitialisation du mot de passe du compte ${v(p.login)}.\n` +
        `Choisissez un nouveau mot de passe avec ce lien (valable ${v(p.validity)}, utilisable une seule fois) :\n${v(p.link)}\n\n` +
        `Si vous n'êtes pas à l'origine de cette demande, contactez immédiatement le support HOMNET.` +
        SIGNATURE,
    }),
  },
  "account.password_changed": {
    clientChannels: ["EMAIL", "PORTAL"],
    console: false,
    render: (p) => ({
      subject: "Votre mot de passe Camera FTP a été modifié",
      text:
        `Bonjour,\n\nLe mot de passe du compte ${v(p.login)} a été modifié le ${v(p.when)}. Les autres appareils ont été déconnectés.\n` +
        `Si vous n'êtes pas à l'origine de ce changement, contactez immédiatement le support HOMNET.` +
        SIGNATURE,
    }),
  },
  "account.contact_changed": {
    clientChannels: ["EMAIL"],
    console: false,
    render: (p) => ({
      subject: "Vos coordonnées Camera FTP ont été modifiées",
      text:
        `Bonjour,\n\nLes coordonnées de vérification du compte ${v(p.login)} ont été modifiées (${v(p.fields)}).\n` +
        `Si vous n'êtes pas à l'origine de ce changement, contactez immédiatement le support HOMNET.` +
        SIGNATURE,
    }),
  },
  "camera.offline": {
    clientChannels: ["PORTAL", "EMAIL", "WHATSAPP"],
    console: true,
    render: (p) => ({
      subject: `Caméra hors ligne : ${v(p.cameraName)}`,
      text:
        `La caméra « ${v(p.cameraName)} » ne transmet plus d'images depuis ${v(p.since)}. ` +
        `Vérifiez l'alimentation et la connexion réseau de la caméra. Vous serez prévenu dès son retour.`,
    }),
  },
  "camera.back_online": {
    clientChannels: ["PORTAL", "WHATSAPP"],
    console: true,
    render: (p) => ({
      subject: `Caméra de retour en ligne : ${v(p.cameraName)}`,
      text: `La caméra « ${v(p.cameraName)} » transmet de nouveau des images depuis ${v(p.since)}.`,
    }),
  },
  "camera.rate_limited": {
    clientChannels: ["PORTAL"],
    console: true,
    render: (p) => ({
      subject: `Fréquence trop élevée : ${v(p.cameraName)}`,
      text:
        `La caméra « ${v(p.cameraName)} » envoie plus d'images que votre offre ne le permet (${v(p.limit)}). ` +
        `Les images en trop sont ignorées. Réglez l'intervalle de capture de la caméra ou changez d'offre.`,
    }),
  },
  "reception.backlog": {
    clientChannels: [],
    console: true,
    render: (p) => ({
      subject: "Réception des images bloquée",
      text:
        `${v(p.count)} fichier(s) déposé(s) par les caméras attendent leur traitement depuis le ${v(p.since)}. ` +
        `Ils sont conservés et seront traités dès le rétablissement. Vérifiez le worker, la base de données et le stockage (MinIO).`,
    }),
  },
  "camera.resolution_exceeded": {
    clientChannels: ["PORTAL", "EMAIL"],
    console: true,
    render: (p) => ({
      subject: `Résolution trop élevée : ${v(p.cameraName)}`,
      text:
        `La caméra « ${v(p.cameraName)} » envoie des images en ${v(p.resolution)}, au-delà de la résolution de votre offre (${v(p.limit)}). ` +
        `Ces images sont refusées. Réduisez la résolution de capture de la caméra ou changez d'offre.`,
    }),
  },
  "video.ready": {
    clientChannels: ["PORTAL", "EMAIL"],
    console: false,
    render: (p) => ({
      subject: `Votre timelapse est prêt : ${v(p.videoName)}`,
      text: `Le timelapse « ${v(p.videoName)} » (${v(p.cameraName)}, ${v(p.period)}) est disponible dans votre espace.${p.warning ? ` Attention : ${v(p.warning)}` : ""}`,
    }),
  },
  "video.failed": {
    clientChannels: ["PORTAL", "EMAIL"],
    console: true,
    render: (p) => ({
      subject: `Échec du timelapse : ${v(p.videoName)}`,
      text: `Le timelapse « ${v(p.videoName)} » n'a pas pu être généré : ${v(p.reason, "erreur technique")}. Vous pouvez relancer la demande.`,
    }),
  },
  "storage.threshold": {
    clientChannels: ["PORTAL", "EMAIL"],
    console: true,
    render: (p) => ({
      subject: `Stockage utilisé à ${v(p.percent)} %`,
      text: `Votre espace « ${v(p.companyName)} » utilise ${v(p.used)} sur ${v(p.quota)} (${v(p.percent)} %). Au-delà du quota, les nouvelles images ne pourront plus être reçues.`,
    }),
  },
  "subscription.expiring": {
    clientChannels: ["EMAIL", "WHATSAPP", "PORTAL"],
    console: true,
    render: (p) => ({
      subject: "Votre abonnement Camera FTP arrive à échéance",
      text: `Votre offre ${v(p.offer)} expire le ${v(p.expiresOn)}. Renouvelez-la pour conserver l'accès à vos images.`,
    }),
  },
  "subscription.expired": {
    clientChannels: ["EMAIL", "WHATSAPP", "PORTAL"],
    console: true,
    render: (p) => ({
      subject: "Votre abonnement Camera FTP a expiré",
      text: `Votre offre ${v(p.offer)} a expiré le ${v(p.expiredOn)}. Contactez HOMNET pour la renouveler.`,
    }),
  },
  "subscription.grace_started": {
    clientChannels: ["EMAIL", "WHATSAPP", "PORTAL"],
    console: true,
    render: (p) => ({
      subject: "Votre abonnement Camera FTP est arrivé à échéance",
      text:
        `Votre offre ${v(p.offer)} est arrivée à échéance le ${v(p.endedOn)}. Une période de grâce vous est accordée jusqu'au ${v(p.graceEndsOn)} : vos caméras continuent d'envoyer leurs images. Sans renouvellement d'ici là, la réception des images et la génération de vidéos s'arrêteront.` +
        SIGNATURE,
    }),
  },
  "subscription.suspended": {
    clientChannels: ["EMAIL", "WHATSAPP", "PORTAL"],
    console: true,
    render: (p) => ({
      subject: "Votre abonnement Camera FTP est suspendu",
      text:
        `Votre offre ${v(p.offer)} est suspendue par HOMNET (${v(p.reason)}). Pendant la suspension, les images de vos caméras ne sont plus reçues et aucune vidéo ne peut être générée ; les images déjà reçues restent consultables. Contactez HOMNET pour rétablir l'abonnement.` +
        SIGNATURE,
    }),
  },
  "subscription.resumed": {
    clientChannels: ["EMAIL", "PORTAL"],
    console: false,
    render: (p) => ({
      subject: "Votre abonnement Camera FTP est rétabli",
      text:
        `Votre offre ${v(p.offer)} est de nouveau active : la réception des images et la génération de vidéos reprennent.` +
        SIGNATURE,
    }),
  },
  "subscription.changed": {
    clientChannels: ["EMAIL", "PORTAL"],
    console: false,
    render: (p) => ({
      subject: "Votre offre Camera FTP a changé",
      text:
        `Votre offre passe de ${v(p.previousOffer)} à ${v(p.offer)}, avec effet immédiat.` +
        (v(p.retentionNotice) ? ` ${v(p.retentionNotice)}` : "") +
        " Le détail des droits de l'offre est disponible dans votre espace, rubrique « Mon offre »." +
        SIGNATURE,
    }),
  },
  "termination.requested": {
    clientChannels: ["EMAIL", "PORTAL"],
    console: true,
    render: (p) => ({
      subject: "Résiliation de votre espace Camera FTP enregistrée",
      text:
        `La résiliation de l'espace « ${v(p.companyName)} » est enregistrée. Votre accès reste ouvert jusqu'au ${v(p.accessEndsOn)} : ` +
        `d'ici là, vous pouvez annuler la résiliation depuis votre espace, sans intervention de HOMNET.`,
    }),
  },
  "termination.access_closed": {
    clientChannels: ["EMAIL"],
    console: true,
    render: (p) => ({
      subject: "Votre accès Camera FTP est fermé",
      text:
        `L'accès à l'espace « ${v(p.companyName)} » est fermé suite à la résiliation. ` +
        `Vos images restent conservées jusqu'au ${v(p.exportEndsOn)} : contactez HOMNET pour en demander l'export.`,
    }),
  },
  "grace.started": {
    clientChannels: ["EMAIL", "WHATSAPP"],
    console: true,
    render: (p) => ({
      subject: "Délai de grâce avant suppression de vos images",
      text: `Les images de l'espace « ${v(p.companyName)} » seront supprimées définitivement le ${v(p.deletionOn)}. Contactez HOMNET avant cette date pour en demander l'export.`,
    }),
  },
  "export.requested": {
    clientChannels: ["PORTAL"],
    console: true,
    render: (p) => ({
      subject: `Demande d'export reçue : ${v(p.cameraName)}`,
      text: `Demande d'export des images de « ${v(p.cameraName)} » (${v(p.period)}). Elle est en attente de validation par HOMNET ; vous serez prévenu de la décision.`,
    }),
  },
  "export.approved": {
    clientChannels: ["EMAIL", "PORTAL"],
    console: false,
    render: (p) => ({
      subject: `Demande d'export validée : ${v(p.cameraName)}`,
      text:
        `Votre demande d'export des images de « ${v(p.cameraName)} » (${v(p.period)}) est validée. L'archive est en préparation : vous serez prévenu dès qu'elle sera téléchargeable.` +
        SIGNATURE,
    }),
  },
  "export.rejected": {
    clientChannels: ["EMAIL", "PORTAL"],
    console: false,
    render: (p) => ({
      subject: `Demande d'export refusée : ${v(p.cameraName)}`,
      text:
        `Votre demande d'export des images de « ${v(p.cameraName)} » (${v(p.period)}) n'a pas été acceptée : ${v(p.reason)}.` +
        SIGNATURE,
    }),
  },
  "export.ready": {
    clientChannels: ["EMAIL", "PORTAL"],
    console: false,
    render: (p) => ({
      subject: "Votre export Camera FTP est prêt",
      text: `L'export « ${v(p.exportName)} » est disponible dans votre espace jusqu'au ${v(p.availableUntil)}.`,
    }),
  },
  "export.failed": {
    clientChannels: ["EMAIL", "PORTAL"],
    console: true,
    render: (p) => ({
      subject: "Votre export Camera FTP n'a pas pu être préparé",
      text:
        `L'export « ${v(p.exportName)} » n'a pas pu être préparé : ${v(p.reason)} ` +
        "Vous pouvez faire une nouvelle demande depuis votre espace ou contacter HOMNET." +
        SIGNATURE,
    }),
  },
  "evidence.requested": {
    clientChannels: ["PORTAL"],
    console: true,
    render: (p) => ({
      subject: `Protection des preuves demandée : ${v(p.cameraName)}`,
      text: `Demande de Protection des preuves pour « ${v(p.cameraName)} » (${v(p.period)}). La protection est activée temporairement en attendant la validation de HOMNET.`,
    }),
  },
  "evidence.renewal_requested": {
    clientChannels: [],
    console: true,
    render: (p) => ({
      subject: `Renouvellement de protection demandé : ${v(p.cameraName)}`,
      text: `Le client demande le renouvellement de la Protection des preuves de « ${v(p.cameraName)} » (${v(p.period)}), active jusqu'au ${v(p.protectedUntil)}.`,
    }),
  },
  "evidence.validated": {
    clientChannels: ["EMAIL", "PORTAL"],
    console: false,
    render: (p) => ({
      subject: `Protection des preuves validée : ${v(p.cameraName)}`,
      text:
        `La Protection des preuves de « ${v(p.cameraName)} » (${v(p.period)}) est validée jusqu'au ${v(p.protectedUntil)} : les images de cette période ne seront pas supprimées automatiquement.` +
        (v(p.paymentPending)
          ? " Elle reste provisoire jusqu'à réception du paiement ; HOMNET vous contactera."
          : "") +
        SIGNATURE,
    }),
  },
  "evidence.renewed": {
    clientChannels: ["EMAIL", "PORTAL"],
    console: false,
    render: (p) => ({
      subject: `Protection des preuves renouvelée : ${v(p.cameraName)}`,
      text:
        `La Protection des preuves de « ${v(p.cameraName)} » (${v(p.period)}) est prolongée jusqu'au ${v(p.protectedUntil)}.` +
        SIGNATURE,
    }),
  },
  "evidence.renewal_rejected": {
    clientChannels: ["EMAIL", "PORTAL"],
    console: false,
    render: (p) => ({
      subject: `Renouvellement de protection refusé : ${v(p.cameraName)}`,
      text:
        `Le renouvellement de la Protection des preuves de « ${v(p.cameraName)} » n'a pas été accepté (${v(p.reason)}). La protection reste active jusqu'au ${v(p.protectedUntil)}.` +
        SIGNATURE,
    }),
  },
  "evidence.ended": {
    clientChannels: ["EMAIL", "PORTAL"],
    console: true,
    render: (p) => ({
      subject: `Fin de la Protection des preuves : ${v(p.cameraName)}`,
      text:
        `La Protection des preuves de « ${v(p.cameraName)} » (${v(p.period)}) a pris fin : ${v(p.cause)}. Les images de cette période suivent de nouveau la politique de conservation.` +
        SIGNATURE,
    }),
  },
};
