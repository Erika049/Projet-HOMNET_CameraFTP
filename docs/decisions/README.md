# Journal des décisions d'architecture

Ce dossier consigne les décisions structurantes du projet. Une décision acceptée ne doit pas
être remise en cause sans une nouvelle décision explicite.

## Format d'une décision

```text
# ADR-000x - Titre

## Statut
Proposée, acceptée, remplacée ou abandonnée

## Contexte
Problème ou contrainte à résoudre

## Décision
Choix retenu

## Conséquences
Impacts positifs, négatifs et actions induites
```

## Décisions initiales

| ID       | Décision                                                                                                                 | Statut   |
| -------- | ------------------------------------------------------------------------------------------------------------------------ | -------- |
| ADR-0001 | Monorepo npm workspaces pour le front-end, le back-end, le worker et le partagé                                          | Acceptée |
| ADR-0002 | Pile TypeScript : NestJS, React, PostgreSQL, Prisma, MinIO, Redis, BullMQ, SFTPGo, FFmpeg                                | Acceptée |
| ADR-0003 | Monolithe modulaire pour l'API, workers séparés pour les traitements longs                                               | Acceptée |
| ADR-0004 | Date de référence de conservation : date de réception (J0)                                                               | Acceptée |
| ADR-0005 | Conservation Premium : 7 jours d'accès courant, puis conservation jusqu'à J37, total 97 jours, grâce de 30 jours incluse | Acceptée |
| ADR-0006 | OTP WhatsApp principal, SMS en secours, 6 chiffres, 5 minutes, 5 tentatives, renvoi après 2 minutes                      | Acceptée |
| ADR-0007 | Taille maximale d'image : 5 Mo configurable, JPEG et PNG obligatoires                                                    | Acceptée |
| ADR-0008 | Timelapse : cadences 5, 10, 15 (défaut) et 25 images par seconde                                                         | Acceptée |
| ADR-0009 | Protection des preuves payante, activée puis validée par un administrateur après paiement                                | Acceptée |
| ADR-0010 | Profil Installateur exclu de la version initiale                                                                         | Acceptée |
| ADR-0011 | Seule une caméra Hikvision est testée en recette ; Dahua et Uniview marqués non vérifiés                                 | Acceptée |
| ADR-0012 | Prisma 6.16.0 épinglé pour compatibilité CommonJS NestJS ; migration vers Prisma 7 planifiée                             | Acceptée |
| ADR-0013 | Réception : SFTPGo écrit les dépôts des caméras directement dans MinIO, l'API est prévenue par l'Event Manager           | Proposée |

### ADR-0012 - Version de Prisma

Prisma 7 impose le générateur `prisma-client`, un chemin de sortie explicite, un fichier
`prisma.config.ts` et un adaptateur de base (`@prisma/adapter-pg` pour PostgreSQL). Ces
changements compliquent le partage du client généré entre l'API et le worker dans un monorepo
CommonJS. La base du projet épingle donc Prisma 6.16.0, compatible avec `prisma-client-js` et
la compilation CommonJS de NestJS. Le passage à Prisma 7 fera l'objet d'une story dédiée,
avec un paquet de base partagé et des tests de non-régression.

### ADR-0013 - Intégration SFTPGo vers MinIO

**Statut.** Proposée (validation de l'équipe attendue).

**Contexte.** Le worker doit lire chaque fichier déposé par une caméra pour le contrôler puis le
classer. Avec le stockage local de SFTPGo, les fichiers restent dans le disque du conteneur
SFTPGo, que le worker ne voit pas, et un volume partagé lierait le worker à la machine de
SFTPGo. L'architecture cible prévoit MinIO pour toutes les images.

**Décision.**

- Chaque compte caméra utilise le stockage S3 de SFTPGo vers MinIO : bucket `MINIO_BUCKET`,
  préfixe `incoming/<id caméra>/`. Le compte reste limité à ce préfixe. L'API crée les comptes
  ainsi et réaligne au démarrage les comptes existants (taille maximale, stockage).
- SFTPGo prévient l'API de chaque dépôt (Event Manager, action HTTP). L'API identifie la caméra,
  vérifie que la clé de l'objet est bien sous son préfixe et met le dépôt en file BullMQ
  `ingestion`.
- Le worker contrôle le fichier (émetteur, abonnement, taille, image complète, format autorisé,
  doublon). Un fichier refusé est copié sous `quarantine/<caméra>/AAAA/MM/JJ/`, tracé dans
  `reception_logs`, puis retiré de `incoming/` (supprimé de la quarantaine après
  `reception.quarantine_retention_days`, 30 jours par défaut) ; un doublon est supprimé et tracé. Une image
  acceptée est classée sous `clients/<login>/…` (CAM-05).

**Conséquences.**

- Plus de fichier image dans le disque de SFTPGo ; le worker et l'API n'accèdent qu'à MinIO.
- SFTPGo stocke chiffrée la clé d'accès MinIO. En production, utiliser une clé MinIO dédiée,
  limitée en écriture au préfixe `incoming/`, plutôt que la clé principale.
- `SFTPGO_S3_ENDPOINT` désigne MinIO vu depuis le conteneur SFTPGo (`http://minio:9000` en
  développement).
- L'action HTTP de SFTPGo n'est pas rejouée si l'API est indisponible : le worker remet en
  file, toutes les 5 minutes (`INGESTION_SWEEP_INTERVAL_SECONDS`), les fichiers restés plus de
  2 minutes dans `incoming/`.
- Classement (CAM-05) : `clients/<login>/<id caméra>/AAAA/MM/JJ/<fichier>`, jour de réception à
  Douala (J0). L'identifiant de caméra, stable, est préféré à son nom, modifiable.

## Décisions à documenter

Les sujets suivants devront faire l'objet d'une décision lorsqu'ils seront traités :

- stratégie de notification WhatsApp et SMS avec le fournisseur Techsoft ;
- modèle de rôles et de permissions ;
- format des vidéos timelapse et paramètres FFmpeg ;
- politique de sauvegarde et de restauration ;
- stratégie de déploiement en recette et en production ;
- modalités de facturation de la protection des preuves.
