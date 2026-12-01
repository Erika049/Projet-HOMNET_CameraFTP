# Composants réutilisables

Ce dossier contient les composants d'interface génériques.

## Règles

- Aucun composant ne contient de règle métier.
- Les composants reçoivent leurs données par props ou par un hook de feature.
- Les composants sont accessibles : libellés, navigation clavier, contraste et focus visible.
- Les états de chargement, d'erreur et de liste vide sont pris en charge.
- Les actions irréversibles passent par un dialogue de confirmation commun.
- Les composants spécifiques à un domaine restent dans `features/`.
