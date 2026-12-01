# File `exports`

Responsable : Yvan TCHAKAM

## Rôle

Préparer les exports d'images archivées demandés par un client et validés par un administrateur.

## Étapes

1. Charger la demande validée.
2. Vérifier les droits et la disponibilité des données.
3. Rassembler les fichiers demandés.
4. Produire une archive sécurisée dans MinIO.
5. Mettre l'archive à disposition par un lien signé de courte durée.
6. Enregistrer la préparation et la remise dans l'audit.
7. Notifier le client.

## Règles

- Aucun export sans demande enregistrée et validation.
- Les données d'un autre client ne peuvent jamais entrer dans l'archive.
- Les liens de téléchargement sont temporaires et révocables.
- L'export ne supprime pas les originaux.
- Le traitement et la remise sont historisés.
