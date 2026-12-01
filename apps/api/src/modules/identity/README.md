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
