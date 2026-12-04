# Module `clients`

Responsable : Erika DZEMAZO

## Périmètre

- Création, modification, activation et désactivation des comptes clients.
- Création automatique de l'espace logique du client à partir de son login.
- Isolation de l'espace client par rapport aux autres clients.
- Consultation du nombre de caméras, du volume consommé, de la date de création et de l'état.
- Consultation de l'historique des principales opérations.
- Récupération du compte et changement d'identifiants.

## Règles

- Le login est obligatoire, unique et non modifiable sans procédure dédiée.
- La désactivation interdit l'accès au portail et bloque les transferts des caméras associées.
- La réactivation ne détruit pas l'historique et ne réactive pas automatiquement un abonnement
  expiré.
- Les données déjà reçues restent soumises aux règles de conservation.
- Toute création, modification ou désactivation est auditée.

## Entités principales

`Client`, `ClientSpace`, lien vers `Subscription`, `Camera` et `AuditLog`.

## État : livré (IAM-02, IAM-03, ABO-04)

> Répartition v1.1 : ces stories sont portées par Wilfried (Dév. 2). La responsable indiquée en tête
> de ce fichier est à mettre à jour d'un commun accord.

- Création : code `CLI-0001`, espace `clients/<login>/`, compte de connexion et lien d'activation
  (72 h) envoyé par WhatsApp et e-mail. Login unique parmi clients et comptes HOMNET (REC-001, REC-002).
- Désactivation : sessions fermées et accès retiré à la requête suivante, liens de téléchargement
  révoqués, transferts caméra bloqués par les écouteurs (REC-022). Réactivation sans perte de données,
  sans rétablir un abonnement expiré (REC-023).
- Résiliation (PC-9) : `TERMINATING` pendant 30 jours (annulable par le client depuis son espace),
  puis `TERMINATED` avec `exportEndsAt` = fin de l'accès + 30 jours. La suppression à `exportEndsAt`
  relève du moteur de conservation (Yvan).

### Blocage des caméras (pour le module `cameras`)

```ts
constructor(hooks: ClientLifecycleHooks) {
  hooks.register({
    name: "cameras",
    onClientDisabled: (clientId) => this.transfer.blockAll(clientId),
    onClientReactivated: (clientId) => this.transfer.unblockAll(clientId),
    onClientTerminated: (clientId) => this.transfer.blockAll(clientId),
  });
}
```
