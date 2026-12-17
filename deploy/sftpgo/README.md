# SFTPGo

SFTPGo est le service d'ingestion des images. Il accepte les transferts FTP, FTPS et SFTP et
permet de créer un compte distinct par caméra.

## Configuration locale

| Élément           | Valeur                          |
| ----------------- | ------------------------------- |
| Image             | `drakkan/sftpgo:v2.8.0`         |
| Administration    | http://localhost:8080/web/admin |
| Identifiant       | `admin`                         |
| Mot de passe      | `admin`                         |
| FTP et FTPS       | port 2121 (FTPS explicite)      |
| SFTP              | port 2022                       |
| Ports passifs FTP | 50000 à 50009                   |
| Healthcheck       | `sftpgo ping`                   |

Ces valeurs sont réservées au développement local. Elles doivent être remplacées dans tout
environnement partagé.

`npm run sftpgo:bootstrap` crée de façon idempotente les comptes `cam-demo-01` et `cam-demo-02`
avec le mot de passe `SFTPGO_DEMO_PASSWORD` (par défaut `Demo123!`) et les permissions caméra.
Le test `sftpgo-transfer.integration.e2e-spec.ts` valide la création, la suspension, la
réactivation, la réinitialisation et la suppression d'un compte sur une instance réelle.

## Protocoles : FTP, FTPS, SFTP (PH-24)

Le protocole choisi à la création de la caméra est le **seul** accepté par son compte de
transfert (filtres SFTPGo posés par l'API, réalignés à chaque démarrage de l'API) :

| Protocole caméra | Accepté                               | Refusé                          |
| ---------------- | ------------------------------------- | ------------------------------- |
| FTP              | FTP sur 2121 (TLS possible)           | SFTP, WebDAV, web               |
| FTPS             | FTP sur 2121 après `AUTH TLS` (exigé) | FTP en clair, SFTP, WebDAV, web |
| SFTP             | SFTP sur 2022                         | FTP, FTPS, WebDAV, web          |

FTPS explicite : la caméra se connecte au port 2121, puis demande le chiffrement (`AUTH TLS`) ;
TLS 1.2 minimum, canaux de commande et de données chiffrés. Le FTPS implicite (port 990) n'est
pas proposé.

**Certificat.** En développement, le service `sftpgo-certs` crée au premier démarrage un
certificat autosigné dans le volume de SFTPGo (`/var/lib/sftpgo/certs`), jamais versionné : un
client doit alors accepter un certificat non vérifié (option « ignorer le certificat » de la
caméra, `--insecure` pour curl). En production, monter le certificat du domaine de réception et
renseigner `SFTPGO_FTPS_CERT_FILE` et `SFTPGO_FTPS_KEY_FILE`.

Vérifier depuis le poste (`<compte>` et `<mot de passe>` d'une caméra en FTPS) :

```sh
curl --ssl-reqd --insecure --user <compte>:<mot de passe> --list-only ftp://127.0.0.1:2121/  # accepté
curl --user <compte>:<mot de passe> --list-only ftp://127.0.0.1:2121/                         # refusé
```

`npm run test:integration -w @camera-ftp/api` vérifie ces règles par de vraies connexions
(listage seul, sans dépôt).

## Brancher une vraie caméra en FTP

En mode passif classique (`PASV`), SFTPGo communique au client l'adresse à laquelle ouvrir la
connexion de données. Dans Docker, l'adresse détectée automatiquement est celle du conteneur
(par exemple `172.18.0.6`), injoignable depuis le réseau de la caméra : la connexion s'ouvre
mais l'envoi d'image échoue. Les clients récents (curl, FileZilla) contournent le problème avec
`EPSV`, pas les caméras.

1. Renseigner dans `.env` l'IP du poste sur le réseau de la caméra :
   `SFTPGO_FTP_PASSIVE_IP=192.168.1.10`.
2. Recréer le conteneur : `docker compose --env-file .env -f deploy/docker-compose.dev.yml up -d sftpgo`.
3. Vérifier : `curl -v --disable-epsv ftp://127.0.0.1:2121/ --user <compte>:<mot de passe> -l`
   doit afficher `227 Entering Passive Mode (192,168,1,10,…)`.
4. Autoriser dans le pare-feu du poste les ports 2121 et 50000-50009 depuis le sous-réseau de la
   caméra uniquement.

### Caméra de référence (validée le 15/12/2026)

Hikvision DS-2CD2135F-IS, firmware V5.3.6 build 151103. Ce firmware ne propose que le FTP simple
(ni FTPS ni SFTP), et ses champs FTP sont courts : c'est pourquoi les identifiants de transfert
font 12 caractères (utilisateur) et 16 caractères (mot de passe), sans symbole.

1. Créer la caméra dans l'administration (protocole **FTP**, intervalle de capture identique à
   celui de la caméra) et noter les identifiants affichés une seule fois.
2. Caméra, **Configuration → Réseau → Paramètres avancés → FTP** : adresse du poste
   (`SFTPGO_FTP_PASSIVE_IP`), port `2121`, utilisateur et mot de passe du compte de transfert,
   « Anonyme » décoché, structure « répertoire racine » (la caméra est identifiée par son compte,
   pas par le chemin), « Téléverser l'image » coché. Le bouton **Test** dépose un fichier `test`
   de quelques octets à la racine du compte.
3. **Configuration → Stockage → Capture** : capture programmée activée, JPEG 1280×720,
   intervalle identique à l'administration (ex. 60 000 ms pour 60 s).
4. **Configuration → Système → Paramètres de l'heure** : fuseau GMT+01:00 et
   « Synchroniser avec l'heure de l'ordinateur » (pas d'accès NTP sur un réseau isolé). Sans
   réglage, l'horloge repart au 01/01/1970 et les images sont mal datées.

Contrôle : chaque capture arrive dans `/srv/sftpgo/data/cameras/<id caméra>/` sous la forme
`<ip>_01_<AAAAMMJJhhmmssmmm>_TIMING.jpg` (heure de la caméra), et le journal SFTPGo trace un
`Upload` par image avec le nom du compte :

```sh
docker logs --since 10m camera-ftp-sftpgo 2>&1 | grep '"sender":"Upload"'
MSYS_NO_PATHCONV=1 docker exec camera-ftp-sftpgo ls -lt /srv/sftpgo/data/cameras/<id caméra>
```

Le compte de transfert n'a que les droits d'envoi et de liste : un client FTP connecté avec ses
identifiants ne peut pas télécharger les images.

## Comptes de transfert

- Un compte par caméra.
- Identifiant généré aléatoirement, jamais le numéro de série.
- Dossier racine limité à l'espace de dépôt de la caméra.
- Droits limités à l'écriture dans ce dossier.
- La réinitialisation d'un compte ne doit pas affecter les autres caméras.
- La suspension d'une caméra bloque le transfert sans supprimer l'historique.

## Filtres

SFTPGo applique les filtres configurés :

- extensions autorisées : JPEG et PNG obligatoires, BMP et WebP optionnels ;
- taille maximale : 5 Mo par défaut, valeur configurable ;
- rejet des fichiers non conformes.

Les fichiers rejetés doivent être traçables dans le journal de réception.

## Intégration avec MinIO et l'API (ADR-0013)

```text
Caméra -> SFTPGo -> MinIO incoming/<caméra>/<fichier>
             \-> action HTTP -> API (file « ingestion ») -> worker : contrôles
                                   refus -> quarantine/<caméra>/AAAA/MM/JJ/ + reception_logs
                                   accepté -> clients/<login>/<caméra>/AAAA/MM/JJ/ + images
```

- Les comptes caméra sont créés par l'API avec le stockage S3 de SFTPGo vers MinIO
  (`SFTPGO_S3_ENDPOINT`, bucket `MINIO_BUCKET`). Au démarrage, l'API réaligne les comptes
  existants : un fichier déposé avant ce changement reste dans l'ancien disque local de SFTPGo.
- Au démarrage, l'API installe aussi l'action `camera-ftp-ingestion` et la règle
  `camera-ftp-ingestion-upload` (Admin SFTPGo → Event Manager), authentifiées par
  `SFTPGO_WEBHOOK_SECRET`.
- Vérifier un dépôt : console MinIO (http://localhost:9001), bucket `cameraftp`. Une image
  acceptée est classée sous `clients/<login>/<id caméra>/AAAA/MM/JJ/` (table `images`, dossier
  du jour `day_folders`) ; les refus sont dans `quarantine/` et dans `reception_logs`.
  `incoming/` ne garde un fichier que le temps de son traitement : un fichier qui y reste est
  repris par le rattrapage du worker (toutes les 5 minutes).

## Coupures et reprise (CAM-12, §15.4)

Aucune image ne doit être perdue sans que HOMNET le voie. Comportement selon l'élément coupé :

| Coupure | Ce qui se passe | Où le voir |
| --- | --- | --- |
| Réseau de la caméra (câble, box, 4G) | La caméra n'envoie plus rien. Sans carte SD, ses captures pendant la coupure sont **perdues côté caméra** (pas de renvoi). Hors ligne après le délai configuré, retour en ligne dès la première image. | Supervision → Historique des interruptions (durée et **images manquées estimées** d'après la fréquence) ; alertes `camera.offline` / `camera.back_online` |
| Envoi coupé en plein fichier | SFTPGo signale un dépôt en erreur ; le fichier partiel n'est jamais présenté comme une image. | `reception_logs` : `INCOMPLETE` |
| MinIO indisponible | SFTPGo refuse le dépôt (erreur FTP côté caméra) ; même perte côté caméra qu'une coupure réseau. | `reception_logs` : `INCOMPLETE` ; historique des interruptions si la panne dépasse le délai hors ligne |
| API indisponible | Le fichier est déposé dans `incoming/` mais SFTPGo ne rejoue pas son appel. | Repris par le rattrapage du worker 2 à 5 min après le dépôt |
| Worker arrêté | Les tâches attendent dans Redis (persistant, `appendonly`). Au redémarrage : traitement de la file puis rattrapage immédiat. | Journal du worker |
| Base ou MinIO indisponible pendant le traitement | 8 tentatives sur environ 30 min, puis le rattrapage relance la tâche toutes les 5 min tant que le fichier est dans `incoming/`. | Au-delà de 45 min : notification console « Réception des images bloquée » (au plus une par heure) |
| Worker interrompu entre l'enregistrement et le retrait de `incoming/` | La reprise reconnaît le dépôt déjà classé et retire le fichier, sans l'inscrire comme doublon. | — |

Limite connue : la caméra de référence n'a pas de carte SD, donc pas de renvoi des captures
perdues (fonction ANR Hikvision). Pour ne rien perdre pendant une coupure réseau, il faut une
carte SD et un firmware qui renvoie les images enregistrées en FTP ; le cahier des charges
ne l'impose pas.

### Recette sur la caméra de référence

Pré-requis : caméra configurée comme ci-dessus, 1 image par minute, `npm run dev` lancé.

1. **Câble débranché 15 min** : caméra hors ligne après environ 10 min, alerte envoyée ;
   rebranchée : en ligne en moins d'une minute, interruption terminée avec environ 14 images
   manquées.
2. **MinIO arrêté 3 min** (`docker stop camera-ftp-minio`) : dépôts en `INCOMPLETE` ; une
   fois MinIO redémarré, les images suivantes sont classées.
3. **API arrêtée 5 min** : les fichiers restent dans `incoming/` ; après redémarrage, le
   rattrapage les classe (journal du worker : « Rattrapage : n dépôt(s) remis en file »).
4. **Worker arrêté 5 min** : les tâches s'accumulent ; au redémarrage, toutes les images sont
   classées dans l'ordre, sans doublon.
5. **Base arrêtée 3 min** (`docker stop camera-ftp-postgres`) : reprises automatiques ; les
   images sont classées après le redémarrage, sans perte ni doublon.

Contrôle final : nombre d'images classées + `reception_logs` refusés + images manquées
estimées = nombre de captures attendues sur la période.

## Sécurité

- Le compte administrateur par défaut doit être changé avant tout environnement partagé.
- Le FTP simple est déconseillé : préférer FTPS ou SFTP.
- Les ports passifs doivent être limités et protégés par le pare-feu.
- Les journaux ne doivent pas contenir de mots de passe.
- Les comptes caméra ne doivent jamais être réutilisés entre caméras.
