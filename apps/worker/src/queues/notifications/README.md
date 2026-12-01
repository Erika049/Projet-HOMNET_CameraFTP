# File `notifications`

Responsable : Wilfried DJEGUE-TANAWA

## Rôle

Envoyer les messages WhatsApp, SMS, e-mail et notifications portail.

## Étapes

1. Valider le destinataire et le modèle de message.
2. Choisir le canal : WhatsApp, puis SMS en secours, e-mail ou portail.
3. Envoyer le message via l'interface du fournisseur.
4. Enregistrer le résultat et l'état d'envoi.
5. Réessayer selon la politique de la file en cas d'erreur transitoire.

## Règles

- L'OTP est envoyé par WhatsApp en priorité, puis par SMS.
- Aucun OTP n'est journalisé en clair.
- Les messages ne contiennent pas d'images sensibles par défaut.
- Le renvoi d'un OTP respecte un délai de 2 minutes.
- Les fournisseurs sont simulés en développement.
