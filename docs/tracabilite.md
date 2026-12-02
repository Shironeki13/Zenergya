# Traçabilité des modifications

## Ce qui est enregistré

- **Sur chaque document** écrit par le serveur : `createdAt` / `createdBy` à la création, `updatedAt` / `updatedBy` à
  chaque écriture (dates ISO, auteur = e-mail de l'utilisateur). Une valeur fournie par le code n'est pas écrasée.
- **Journal** (collection `journal`) pour les objets sensibles (`COLLECTIONS_JOURNALISEES` dans `src/lib/audit/journal.ts` :
  clients, contrats, sites, prestations, compteurs, tiers, utilisateurs, rôles, référentiels) : une entrée par création,
  modification (champs avant → après) ou suppression, avec l'auteur et la date.
  - Écritures directes : l'état d'avant est relu, l'écart est exact.
  - Lots et transactions : seules les valeurs écrites sont connues (« avant » non renseigné).

Le mécanisme est posé une fois sur le SDK Admin (`src/lib/audit/trace.ts`, installé par `src/lib/firebase-admin.ts`) :
aucune écriture serveur n'y échappe. Le journal ne fait jamais échouer l'écriture qu'il trace.

## Auteur

1. déclaré par le code : `avecActeur(email, () => …)` (écritures nommées, imports : « x@… (import) », « x@… (API) ») ;
2. sinon l'utilisateur de la requête (noté à la vérification de la session, ou lu dans le cookie de session) ;
3. sinon « système » (scripts, tâches planifiées).

## Écritures du navigateur

Le paramétrage (référentiels, utilisateurs, rôles) passe désormais par le serveur (`createParam`, `updateParam`,
`deleteParam`, `deleteParamCascade` dans `src/services/ecritures-admin.ts`), avec contrôle des droits : module
Paramétrage (indices : aussi Facturation › Indices), utilisateurs et rôles réservés aux administrateurs.

Restent écrits directement par le navigateur (non tracés) : l'import en masse des DJU et la bibliothèque de prix.
Les règles Firestore autorisent encore l'écriture directe des référentiels : à fermer une fois l'import DJU passé
par le serveur.

## Consultation

Fiches client, contrat, site, utilisateur et rôle : ligne « Créé le … par … · Modifié le … par … » et bouton
**Historique** (lecture `historique`, contrôlée comme la fiche ; utilisateurs et rôles : administrateurs). La
collection `journal` n'est pas lisible par le navigateur (règles Firestore).

## Conservation : règle TTL (à créer une fois par projet, avec accord)

Chaque entrée porte `expireAt` (+3 ans). Firestore ne supprime ces entrées que si une règle TTL existe :

```bash
gcloud firestore fields ttls update expireAt --collection-group=journal --enable-ttl --project=<projet>
```
