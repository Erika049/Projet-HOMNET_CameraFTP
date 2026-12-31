# Module `notifications`

Responsable : Wilfried DJEGUE-TANAWA

## Périmètre

- Envoi des OTP par WhatsApp, puis SMS en secours.
- Notifications de création ou d'activation de compte.
- Alertes de caméra inactive ou de retour en ligne.
- Notifications de génération vidéo terminée ou en échec.
- Alertes de seuil de stockage.
- Rappels d'expiration d'abonnement.
- Notifications d'archivage, d'export et d'incident.
- Historisation des messages envoyés.

## Règles

- Fournisseur WhatsApp et SMS : Techsoft Bulk SMS & WhatsApp.
- Interface commune pour les fournisseurs, avec une implémentation simulée en développement.
- Les messages ne contiennent pas d'images sensibles en pièce jointe par défaut.
- Chaque notification conserve la date, le destinataire, l'objet et l'état d'envoi.
- Les envois sont soumis à un contrôle de fréquence.
- Les OTP ne sont jamais journalisés en clair.
- En développement, les OTP sont affichés dans la console et les e-mails vont dans Mailpit.

## Entités principales

`Notification`, `NotificationTemplate`, `NotificationPreference`.

## Dépendances

Fournisseurs WhatsApp et SMS, SMTP, module `audit`.

## État : livré (NOT-01, NOT-02)

- `NotificationsService.notify({ event, clientId, payload })` : rédige le message de l'événement
  (`templates.ts`), choisit les canaux, historise chaque envoi et le livre par la file BullMQ
  `notifications` (3 essais, WhatsApp → SMS en secours).
- `sendSensitive(...)` : envoi immédiat d'un message contenant un lien secret ; le corps historisé
  est masqué. `sendOtp(...)` : codes OTP, jamais écrits en base ni dans la file.
- Contrôle de fréquence : `dedupeKey` + `dedupeWindowSeconds` (ex. une alerte « caméra hors ligne »
  par caméra toutes les 30 min).
- Routes : `GET /notifications` (cloche et page Notifications du portail ou de la console ;
  `unread=true` pour les non lues, `unread` dans la réponse = total des non lues),
  `POST /notifications/:id/read`, `POST /notifications/read-all` (portail : les siennes ;
  console : toutes celles de la console), `DELETE /notifications/:id` et `DELETE /notifications`
  (« Supprimer » / « Tout supprimer » : retirées de la cloche et de la page via `dismissed_at`,
  gardées dans l'historique des envois), `GET /admin/notifications/history` (destinataires masqués).

### Événements à déclencher par les autres modules

| Événement                                                | Module               | Variables attendues                                                 |
| -------------------------------------------------------- | -------------------- | ------------------------------------------------------------------- |
| `camera.offline`, `camera.back_online`                   | cameras (Erika)      | `cameraName`, `since` ; `dedupeKey: camera:<id>`                    |
| `camera.rate_limited`                                    | ingestion (Erika)    | `cameraName`, `limit`                                               |
| `video.ready`, `video.failed`                            | video (Lionel)       | `videoName`, `cameraName`, `period`, `warning` ou `reason`          |
| `storage.threshold`                                      | subscriptions (Yvan) | `companyName`, `used`, `quota`, `percent`                           |
| `subscription.expiring`, `subscription.expired`          | subscriptions (Yvan) | `offer`, `expiresOn` ou `expiredOn`                                 |
| `export.requested`, `export.approved`, `export.rejected` | portal / admin       | `cameraName`, `period`, `reason` (refus)                            |
| `export.ready`, `export.failed`, `evidence.requested`    | exports / portal     | `exportName`, `availableUntil` ou `reason` ; `cameraName`, `period` |

```ts
await this.notifications.notify({
  event: "camera.offline",
  clientId: camera.clientId,
  payload: { cameraName: camera.name, since: "2 h 14" },
  dedupeKey: `camera:${camera.id}`,
});
```

Fournisseur Techsoft : l'adaptateur HTTP (`providers/messaging.provider.ts`) est générique. Le
format exact de leur API (URL, champs, réponse) reste à brancher avec la documentation Techsoft.
