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
