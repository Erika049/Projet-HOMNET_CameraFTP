# Module `retention`

Responsable : Yvan TCHAKAM

## Périmètre

- Calcul quotidien de l'âge des images à partir de la date de réception (J0).
- Application des règles de conservation de l'offre.
- Archivage, masquage, restauration et suppression.
- Traitement des demandes d'exportation d'archives.
- Vérification des protections de preuves avant suppression.
- Journalisation de toutes les opérations.

## Règles de conservation

- Conservation standard : 7 jours.
- Offre Premium : 7 jours d'accès courant, puis conservation jusqu'à J37 avec accès selon les
  droits, puis traitement de fin de conservation.
- Conservation totale visée : 97 jours à compter de J0.
- Délai de grâce : 30 jours inclus dans les 97 jours.
- Après J97 : suppression automatique, sauf conservation exceptionnelle.
- Entre J38 et J97, seul un administrateur peut accéder aux données lorsque l'abonnement du
  client est actif.

## Règles de sécurité

- Masquer, archiver et supprimer sont trois actions distinctes.
- Une suppression définitive est précédée du contrôle des abonnements, des exports en cours et
  des protections de preuves.
- Une suppression est traçable et n'est jamais déclenchée par un simple changement de
  visibilité.
- La version originale est préservée tant que la conservation l'exige.
- La compression ne dégrade jamais silencieusement la preuve originale.

## Entités principales

`RetentionRule`, `DailyFolder`, `Archive`, `ExportRequest`, `EvidenceProtection`, `AuditLog`.
