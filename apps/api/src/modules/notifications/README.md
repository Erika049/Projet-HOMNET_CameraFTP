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
