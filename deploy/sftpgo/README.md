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
| FTP               | port 2121                       |
| SFTP              | port 2022                       |
| Ports passifs FTP | 50000 à 50009                   |
| Healthcheck       | `sftpgo ping`                   |

Ces valeurs sont réservées au développement local. Elles doivent être remplacées dans tout
environnement partagé.

`npm run sftpgo:bootstrap` crée de façon idempotente les comptes `cam-demo-01` et `cam-demo-02`
avec le mot de passe `SFTPGO_DEMO_PASSWORD` (par défaut `Demo123!`) et les permissions caméra.
Le test `sftpgo-transfer.integration.e2e-spec.ts` valide la création, la suspension, la
réactivation, la réinitialisation et la suppression d'un compte sur une instance réelle.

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

Caméra de référence testée : Hikvision DS-2CD2135F-IS, firmware V5.3.6 build 151103. Ce
firmware ne propose que le FTP simple (ni FTPS ni SFTP). Dans la page FTP de la caméra :
décocher « Anonyme », port `2121`, structure « répertoire racine » (la caméra est identifiée
par son compte de transfert, pas par le chemin).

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

## Intégration prévue

```text
Caméra -> SFTPGo -> MinIO (dossier de la caméra)
                 -> webhook API -> validation -> métadonnées -> base
```

L'intégration exacte entre SFTPGo et MinIO sera mise en place dans la story d'ingestion. En
développement, le stockage local de SFTPGo peut être utilisé pour démarrer, mais la cible est
MinIO.

## Sécurité

- Le compte administrateur par défaut doit être changé avant tout environnement partagé.
- Le FTP simple est déconseillé : préférer FTPS ou SFTP.
- Les ports passifs doivent être limités et protégés par le pare-feu.
- Les journaux ne doivent pas contenir de mots de passe.
- Les comptes caméra ne doivent jamais être réutilisés entre caméras.
