# Module `audit`

Responsable : Yvan TCHAKAM

## Périmètre

- Journal append-only des actions sensibles.
- Enregistrement de l'acteur, de son rôle, de l'action, de la cible, du client concerné, de la
  date, du résultat et du contexte de requête.
- Consultation filtrée et paginée par les profils habilités.
- Export contrôlé du journal si nécessaire.

## Actions à auditer

- Connexion et échec de connexion.
- Création, modification et désactivation de compte.
- Ajout et suppression de caméra.
- Modification des droits.
- Consultation administrative d'archives.
- Génération vidéo.
- Téléchargement et exportation.
- Archivage et suppression.
- Demande et levée de protection des preuves.

## Règles

- Le journal ne peut pas être modifié ni supprimé par une action applicative.
- Aucun secret, OTP, mot de passe ou URL signée complète n'y est enregistré.
- Les entrées sont conservées selon la politique de HOMNET.
- Le journal est distinct des logs techniques.
- L'identifiant de requête permet de relier une action à ses logs.

## Entités principales

`AuditLog`.

## État : livré (IAM-07, REC-025)

> Répartition v1.1 : IAM-07 est porté par Wilfried (Dév. 2).

- Le trigger `audit_logs_no_update_delete` refuse toute modification ou suppression en base.
- Chaque entrée reçoit une référence lisible (`AUD-2026-00042`) communiquée dans les écrans.
- Les métadonnées dont la clé évoque un secret (`password`, `otp`, `code`, `token`, `url`…) sont
  remplacées par `[redacted]`.
- Routes : `GET /admin/audit` (filtres utilisateur, action, catégorie, période, client),
  `GET /admin/audit/actors`, `GET /admin/audit/export.csv` (l'export est lui-même audité).

```ts
await this.audit.record(
  {
    action: "camera.created", // ajouter le libellé dans AUDIT_ACTIONS (packages/shared)
    actor: actorOf(user),
    meta, // @ReqMeta() dans le contrôleur
    target: { type: "camera", id: camera.id, label: `${camera.name} · ${client.companyName}` },
    clientId: camera.clientId,
  },
  tx,
); // dans la transaction de l'action
```
