# Architecture

## 1. Objectif

La plateforme reçoit des images envoyées périodiquement par des caméras de vidéosurveillance,
les conserve dans un stockage objet privé, les expose à leurs propriétaires via un portail Web et
produit des vidéos timelapse à la demande. Elle doit rester exploitable pour un parc de 1 à 100
caméras et pouvoir évoluer sans remise en cause de l'architecture.

## 2. Principes directeurs

1. **Ne pas réinventer** : SFTPGo pour les transferts, MinIO pour le stockage, BullMQ pour les
   tâches, FFmpeg pour la vidéo.
2. **Monolithe modulaire** : une seule API NestJS découpée en modules métier. Pas de
   microservices pour la version initiale.
3. **Rien de figé dans le code** : offres, quotas, formats d'image, taille maximale et cadence
   vidéo sont des paramètres en base.
4. **Sécurité par défaut** : aucune ressource publique, droits vérifiés côté serveur à chaque
   requête, isolation stricte entre clients.
5. **Fournisseurs interchangeables** : WhatsApp, SMS et e-mail passent par une interface commune
   avec une implémentation simulée pour le développement.
6. **Traçabilité** : les actions sensibles sont enregistrées dans un journal d'audit.

## 3. Composants

| Composant     | Technologie                      | Responsabilité                                     |
| ------------- | -------------------------------- | -------------------------------------------------- |
| `apps/web`    | React, Vite, TypeScript, Mantine | Portail client et console d'administration         |
| `apps/api`    | NestJS, TypeScript, Prisma       | API REST, authentification, droits, modules métier |
| `apps/worker` | BullMQ, FFmpeg, Prisma, MinIO    | Réception, timelapse, notifications, exports       |
| SFTPGo        | Service d'ingestion              | Comptes de transfert par caméra, FTP/FTPS/SFTP     |
| PostgreSQL    | Base relationnelle               | Clients, caméras, images, vidéos, offres, audit    |
| MinIO         | Stockage objet                   | Images originales, vignettes, vidéos, exports      |
| Redis         | File de messages                 | Files BullMQ et données éphémères (OTP, sessions)  |
| Caddy         | Reverse proxy                    | HTTPS, routage, terminaison TLS                    |
| Mailpit       | SMTP de développement            | Capture des e-mails locaux                         |

## 4. Frontières entre applications

- `apps/web` ne parle qu'à l'API via HTTP. Elle ne contacte jamais PostgreSQL, MinIO, Redis ou
  SFTPGo directement.
- `apps/api` est propriétaire des règles métier et de l'accès aux données.
- `apps/worker` partage les contrats de `packages/shared` et la base PostgreSQL. Il possède ses
  adapters Prisma, MinIO et FFmpeg, mais ne décide pas des droits ni des quotas.
- `packages/shared` contient uniquement des types, schémas de validation et constantes. Aucune
  logique d'accès aux données.
- SFTPGo est un service d'infrastructure : il ne décide pas des droits métier. L'API vérifie
  toujours l'émetteur et le contenu reçu.

## 5. Flux : réception d'une image

1. La caméra se connecte à SFTPGo avec son compte dédié (FTP, FTPS ou SFTP).
2. SFTPGo applique les filtres configurés (extension, taille maximale) et écrit le fichier dans
   MinIO, dans le dossier de la caméra.
3. SFTPGo appelle le webhook de l'API à la fin du dépôt.
4. L'API vérifie que l'émetteur correspond à une caméra enregistrée et autorisée.
5. L'API contrôle le fichier, applique les limites de l'offre, extrait les métadonnées et
   enregistre l'image en base.
6. En cas de rejet, le fichier est isolé et l'événement est inscrit dans le journal de réception.
7. La caméra passe à l'état `active` et sa date de dernière réception est mise à jour.

Règles associées :

- Un fichier incomplet ou non conforme n'est jamais présenté comme une image disponible.
- Les doublons sont évités ou signalés.
- La date de réception est la référence contractuelle (J0).
- La date de capture est conservée lorsqu'elle est disponible et fiable.

## 6. Flux : génération d'un timelapse

1. Le client choisit une caméra, une date, une heure de début, une heure de fin et une cadence.
2. L'API vérifie la propriété de la caméra, les droits du client, la période demandée, les images
   disponibles et l'existence éventuelle d'une vidéo sur la même période.
3. L'API crée une demande au statut `PENDING` puis place une tâche BullMQ avec l'identifiant
   de la demande.
4. Le worker passe la demande à `en_cours`, récupère les images de la période dans MinIO, les
   ordonne chronologiquement et lance FFmpeg à la cadence choisie.
5. La vidéo est enregistrée dans MinIO, les métadonnées dans PostgreSQL, puis la demande passe à
   `terminee` ou `terminee_avec_avertissement`.
6. En cas d'absence totale d'image ou d'erreur définitive, la demande passe à `echec` et le motif
   est conservé. Une vidéo supprimée est masquée par suppression logique, sans toucher aux images.
7. Le client est notifié. Les images originales ne sont jamais modifiées ni supprimées par la
   génération. La lecture et le téléchargement utilisent des URLs MinIO signées.

Cadences de référence : 5, 10, 15 (défaut) et 25 images par seconde. La cadence est indépendante
de la fréquence de capture de la caméra.

## 7. Flux : conservation et archivage

1. Chaque heure, une tâche planifiée de l'API (verrou Redis) calcule l'âge des dossiers jour à
   partir de leur date de réception (J0).
2. Elle applique les règles de l'offre actuelle du client : fin de l'accès courant à J7 ou J37,
   retrait de l'espace client jusqu'à J67, délai de grâce de J68 à J97, fin de conservation à J97
   (détail : `apps/worker/src/queues/retention/README.md`).
3. Avant toute suppression, elle vérifie les exports en cours et les protections de preuves.
4. Masquer, archiver, restaurer et supprimer sont des opérations distinctes et tracées.
5. Les images d'un client résilié sont supprimées à la fin de sa fenêtre d'export (accès fermé
   à J+30 de la résiliation, export possible jusqu'à J+60), avec les mêmes contrôles.

## 7 bis. Flux : exports d'archives (CON-05, PC-9)

1. Le client demande un export depuis son portail ; HOMNET le valide ou le refuse. HOMNET peut
   aussi créer un export depuis la console, validé d'office : pour un client actif, ou pour un
   client résilié ou expiré pendant sa fenêtre d'export (30 jours après la fermeture de l'accès,
   90 jours après l'expiration, J+30 pour les anciennes images d'une caméra transférée).
2. Une tâche planifiée de l'API (chaque minute, verrou Redis) génère les demandes validées une à
   une : ZIP construit en flux vers MinIO (`<espace client>/exports/<demande>.zip`), avec un
   manifeste CSV (dates, empreinte SHA-256 de l'original, copie compressée ou non).
3. L'archive est téléchargeable 7 jours par lien signé (portail et console), puis supprimée.
4. Sans image conservée sur la période ou en cas d'erreur, la demande passe en échec avec son
   motif. Création, génération, échec, remise et expiration sont journalisées ; le client est
   notifié (détail : `apps/worker/src/queues/exports/README.md`).

Règles de référence :

- Conservation standard : 7 jours.
- Offre Premium : 7 jours d'accès courant, puis conservation jusqu'à J37 avec accès selon les
  droits de l'offre, puis traitement de fin de conservation.
- Conservation totale visée : 97 jours à compter de la date de réception.
- Délai de grâce : 30 jours inclus dans les 97 jours, avant suppression définitive.
- Protection des preuves : suspend la suppression automatique des images concernées jusqu'à la
  levée de la mesure.

## 8. Déploiement

| Environnement | Usage                                          | Services                                         |
| ------------- | ---------------------------------------------- | ------------------------------------------------ |
| Développement | Poste de chaque développeur                    | Docker Compose local, applications en mode watch |
| Recette       | Validation d'équipe et caméra Hikvision réelle | Déploiement automatique depuis `develop`         |
| Production    | Service HOMNET                                 | Datacenter propre, sauvegardes, supervision      |

Le détail des services locaux est dans [`../deploy/README.md`](../deploy/README.md).

## 9. Ce que l'architecture ne fait pas

- Pas de streaming vidéo en direct.
- Pas d'enregistrement continu RTSP.
- Pas d'analyse intelligente, de reconnaissance faciale ou de lecture de plaques.
- Pas de pilotage à distance des caméras.
- Pas d'application mobile native.
- Pas de facturation comptable complète.
