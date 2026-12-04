# Module `identity`

Responsable : Wilfried DJEGUE-TANAWA

## Périmètre

- Connexion par login et mot de passe.
- Vérification complémentaire par OTP.
- Sessions JWT en cookies `httpOnly` et jetons de rafraîchissement révocables.
- Gestion des utilisateurs, des rôles et des permissions.
- Réinitialisation du mot de passe.
- Historisation des connexions, échecs et validations OTP.

## Règles

- OTP à 6 chiffres, validité de 5 minutes, 5 tentatives maximum, renvoi possible après 2 minutes.
- OTP stocké haché dans Redis, jamais en clair en base.
- WhatsApp en canal principal, SMS en secours, puis procédure support.
- La désactivation d'un compte retire immédiatement les accès.
- Les rôles sont vérifiés par des gardes sur chaque route.
- Toute connexion, tout échec et toute validation sont audités.

## Entités principales

`User`, `Role`, `Session` ou `RefreshToken`, `Permission`.

## Routes cibles

`/api/v1/auth/login`, `/auth/otp/verify`, `/auth/otp/resend`, `/auth/refresh`, `/auth/logout`,
`/auth/password/forgot`, `/auth/password/reset`.

## État : livré (IAM-01, IAM-04, IAM-05, IAM-06, IAM-08, IAM-09)

| Élément                                                                                             | Fichier                                                |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Connexion en deux étapes, sessions, changement de mot de passe                                      | `auth.service.ts`, `auth.controller.ts`                |
| OTP (6 chiffres, 5 min, 5 tentatives, renvoi 2 min, WhatsApp puis SMS)                              | `otp.service.ts`                                       |
| Mot de passe oublié (code 10 min), lien HOMNET (30 min), mot de passe temporaire, activation (72 h) | `password-reset.service.ts`                            |
| Jetons d'accès (15 min) et de rafraîchissement à rotation, révocables                               | `token.service.ts`                                     |
| Coupure immédiate des accès (cache d'état + version de session)                                     | `session-state.service.ts`                             |
| Profils et permissions (moindre privilège)                                                          | `packages/shared/src/identity.ts` (`ROLE_PERMISSIONS`) |
| Équipe HOMNET (super-administrateur)                                                                | `staff.service.ts`, `staff.controller.ts`              |
| Accès aux images, vidéos et exports                                                                 | `file-access.service.ts`, `files.controller.ts`        |

Mot de passe : 8 caractères minimum avec majuscule, minuscule, chiffre et symbole (spécification
HOMNET du 04/12/2026). Le profil « Installateur » est exclu (décision HOMNET).

## Intégration pour les autres modules

Toute route est protégée par défaut (gardes globaux). Pour une route :

```ts
@Get(":id")
@RequirePermissions("cameras.read")            // permission, jamais un rôle
get(@CurrentUser() user: AuthUser, @Param("id") id: string) { ... }
```

Isolation client (REC-012) et téléchargements (IAM-08), par exemple dans `images` ou `video` :

```ts
// 1. Filtrer toute requête : { clientId } pour un client, {} pour HOMNET
const where = { ...this.fileAccess.clientScope(user), cameraId };
// 2. Contrôler la propriété d'une ressource lue par identifiant (404 si autre client)
this.fileAccess.assertClientAccess(user, image.clientId, "Image");
// 3. Émettre un lien temporaire (5 min), personnel et révocable : jamais d'URL MinIO au navigateur
return this.fileAccess.issueDownloadLink(
  user,
  {
    clientId: image.clientId,
    storagePrefix: client.storagePrefix,
    objectKey: image.objectKey,
    filename: "entree-2026-12-04.jpg",
    kind: "image",
    resourceId: image.id,
    disposition: "inline",
  },
  meta,
);
```

`/api/v1/files/:token` revérifie la session et les droits à chaque téléchargement.
