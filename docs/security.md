# Sécurité fonctionnelle

## 1. Principes

- Moindre privilège pour tous les profils.
- Isolation stricte entre clients.
- Aucune ressource publique par défaut.
- Vérification des droits côté serveur à chaque requête.
- Traçabilité des actions sensibles.
- Secrets hors du dépôt Git.

## 2. Profils et droits

| Profil               | Périmètre                                                                |
| -------------------- | ------------------------------------------------------------------------ |
| Super-administrateur | Accès global, gestion des administrateurs, paramètres généraux, journaux |
| Administrateur       | Gestion courante des clients, caméras, archives, exports autorisés       |
| Opérateur support    | Consultation limitée au support et suivi des incidents                   |
| Client               | Ses caméras, ses images, ses vidéos et son profil uniquement             |

Le profil « Installateur » est exclu de la version initiale.

## 3. Isolation entre clients

- Chaque requête authentifiée est filtrée par l'identifiant du client connecté.
- Un garde commun rejette tout accès à une caméra, une image, une vidéo, un dossier ou un
  export appartenant à un autre client.
- Les identifiants des ressources d'un autre client renvoient `404`, pas `403`.
- Les URLs de téléchargement sont signées et de courte durée.
- Aucun identifiant de client ne peut être déduit d'un identifiant de ressource.
- Les tests d'intégration doivent inclure un scénario de tentative d'accès croisé.

## 4. Authentification

- Mot de passe haché avec Argon2.
- Login unique et non modifiable sans procédure dédiée.
- OTP à 6 chiffres après la saisie du mot de passe.
- OTP stocké haché dans Redis, jamais en clair en base.
- Validité de 5 minutes, 5 tentatives maximum, renvoi possible après 2 minutes.
- WhatsApp en canal principal, SMS en secours, puis procédure support.
- Sessions JWT courtes en cookies `httpOnly`, `Secure` et `SameSite`.
- Jeton de rafraîchissement révocable.
- Toute connexion, tout échec et toute validation OTP sont historisés.
- La désactivation d'un compte retire immédiatement les accès.

Implémentation actuelle :

- Argon2id pour les mots de passe ; login normalisé en minuscules.
- Access token JWT HS256 de 15 minutes dans un cookie `session` `HttpOnly`, `SameSite=Lax`,
  `Secure` en production, ou en `Authorization: Bearer`.
- Refresh token opaque de 7 jours, haché en base et renouvelé par rotation ; cookie `refresh`
  limité au chemin `/api/v1/auth`.
- OTP de 6 chiffres haché en HMAC-SHA256 dans Redis avec le `challengeId` comme sel ; 5 minutes de
  validité, 5 tentatives et 2 minutes avant renvoi.
- Sessions révocables en base, contrôle du statut du compte et du client à chaque requête.
- `AuthEvent` journalise connexion, OTP, rafraîchissement, déconnexion, échecs et changements de
  mot de passe.
- `mustChangePassword` bloque les routes vidéo avec `403 PASSWORD_CHANGE_REQUIRED`.
- `OTP_DEBUG=true` n’expose le code que hors production ; les notifications réelles WhatsApp/SMS
  restent simulées.
- Limitation de débit distribuée à ajouter avant la recette finale.

## 5. Comptes de transfert des caméras

- Un compte de transfert distinct par caméra.
- Identifiants générés aléatoirement, jamais le numéro de série.
- Compte limité au dossier de dépôt de sa caméra.
- La réinitialisation d'un compte n'affecte pas les autres caméras.
- La suspension d'une caméra bloque son transfert sans supprimer son historique.
- Le numéro de série est un identifiant, pas un secret.

## 6. Images et fichiers

- Bucket MinIO privé.
- Consultation et téléchargement uniquement après vérification des droits.
- Les originaux sont distingués des copies compressées et des vidéos dérivées.
- Taille maximale par image : 5 Mo, valeur configurable.
- Formats pris en charge : JPEG et PNG obligatoires, BMP et WebP optionnels.
- Les fichiers non conformes sont rejetés et inscrits au journal de réception.
- Aucun fichier incomplet n'est présenté comme une image disponible.
- Les doublons sont évités ou signalés.

## 7. Transports

- HTTPS via Caddy pour le portail et l'API.
- FTPS ou SFTP recommandés pour les caméras.
- FTP simple uniquement si la caméra ne propose rien d'autre, avec un réseau et des comptes
  dédiés.
- Les ports passifs FTP sont limités à une plage documentée.

## 8. Secrets

- Toutes les valeurs sensibles passent par des variables d'environnement.
- `.env` est ignoré par Git. Seul `.env.example` est versionné, sans valeur réelle.
- Les secrets de production sont fournis par la référente DevOps.
- Toute fuite impose un changement immédiat du secret et une information à l'équipe.
- Les journaux ne contiennent jamais de mot de passe, d'OTP, de jeton ou d'URL signée complète.

## 9. Audit

Le journal d'audit conserve au minimum :

- la date et l'heure ;
- l'acteur et son rôle ;
- l'action ;
- la ressource concernée ;
- le client concerné ;
- le résultat ou le motif d'échec ;
- l'adresse IP et l'identifiant de requête lorsque disponibles.

Le journal est append-only. Aucune action d'administration ne doit pouvoir le modifier
silencieusement.

## 10. Conservation et protection des preuves

- La date de référence est la date de réception (J0).
- La suppression définitive est précédée de contrôles : abonnement, exports en cours,
  protections de preuves, obligations de conservation.
- Masquer, archiver, restaurer et supprimer sont des actions distinctes et tracées.
- La protection des preuves suspend la suppression automatique jusqu'à sa levée.
- La protection des preuves est une option payante : activation temporaire, information de
  l'administrateur, validation après paiement, désactivation possible en cas de non-paiement.
- Les exports sont préparés et remis de manière sécurisée, avec historisation de la demande, de
  la validation et de la remise.

## 11. Données personnelles

- Le service informe les clients de leurs responsabilités en matière de vidéosurveillance.
- Les conditions contractuelles précisent les rôles et obligations de HOMNET et du client.
- Les durées de conservation sont appliquées automatiquement.
- Les accès sont limités aux personnes habilitées.
- Toute demande d'une personne concernée est traitée selon la procédure définie par HOMNET.
