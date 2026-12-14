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
