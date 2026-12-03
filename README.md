# Zenergya

ERP de l'exploitation : clients et contrats, sites et prestations, facturation (P1 à P6, révision, avoirs, facturation
électronique), compteurs et énergie, travaux (devis, affaires, heures), achats et pilotage. Application web Next.js
servie par Cloud Run, données dans Firebase (Firestore, Authentication, Storage).

## Fonctionnement

```
Navigateur ── connexion Firebase Auth (e-mail/mot de passe ou Google)
   │           └─> POST /api/auth/session : cookie de session httpOnly, droits relus à chaque appel
   ▼
Cloud Run « zenergya » (Next.js 15, image du Dockerfile, europe-west9)
   ├─> pages, server actions et routes API (src/app)
   ├─> Firestore (Admin SDK, compte de service du service) : toutes les données métier
   ├─> Storage : PDF des factures et avoirs archivés, pièces jointes, documents des contrats
   ├─> BigQuery (lecture) : factures fournisseurs d'énergie (FrnEnergies), historique CMI
   └─> sources publiques : INSEE (indices), EMMY / C2EMARKET (CEE), répertoire des entreprises (SIRET)

Cloud Scheduler
   ├─> Cloud Function indices-sync            : mise à jour quotidienne des indices
   ├─> Cloud Function notifications-rappels   : rappels par mail (échéances, validations)
   └─> POST /api/sites/amounts (CRON_SECRET)  : recalcul nocturne des montants des sites
```

Le navigateur ne lit en direct que les **référentiels** (sociétés, TVA, indices…), selon `firestore.rules`. Tout le
reste passe par le serveur, qui applique le **périmètre** de l'utilisateur (sociétés, agences, secteurs) et ses
**modules**. Les factures sont numérotées et archivées par le serveur seulement ; une facture émise ne se supprime pas
(annulation par avoir). Chaque écriture est tracée (auteur, date, journal des collections sensibles).

## Modules

| Module | Contenu | Documentation |
|---|---|---|
| Pilotage | tableau de bord, suivi facturation, prévisionnel, budgets, dérives P1, simulation de révision | [analytique](docs/analytique.md) |
| Clients et contrats | clients, syndics et payeurs, contrats, sites, propositions (IA), contrathèque, demandes commerce | [propositions](docs/propositions.md), [répertoire](docs/repertoire-entreprises.md), [notifications](docs/notifications.md) |
| Facturation | manuelle et groupée, factures, avoirs, encours et relances, facturation électronique, régularisation P1, suivi analytique, export comptable, indices | [facturation](docs/facturation.md), [RFE](docs/facturation-electronique.md), [pièces jointes](docs/pieces-jointes-factures.md), [P1](docs/parametrage-p1.md), [règles P1](docs/p1-regles-metier.md), [export](docs/export-comptable.md), [indices](docs/indices-automatiques.md) |
| Compteurs et énergie | compteurs, relevés, alertes de consommation | [imports](docs/imports.md) |
| Travaux | devis, affaires P5 / P6 (situations, retenue de garantie, rentabilité), heures, bibliothèque de prix | [devis](docs/devis.md), [affaires P6](docs/affaires-p6.md), [rentabilité](docs/rentabilite.md), [heures](docs/heures.md), [bibliothèque](docs/bibliotheque-prix.md) |
| Achats | commandes (validation N+1 / N+2 / achats), contrats d'énergie et contrôle des factures fournisseurs | [commandes](docs/commandes.md), [énergie](docs/contrats-energie.md) |
| Paramétrage | référentiels, utilisateurs et rôles, imports en masse, clés d'API | [imports](docs/imports.md), [API externe](docs/api-externe.md), [périmètre](docs/perimetre.md) |

Les droits se donnent par module ou sous-module (`src/lib/modules.ts`) et par périmètre, sur la fiche de
l'utilisateur ou de son rôle. Voir [docs/securite.md](docs/securite.md) et [docs/perimetre.md](docs/perimetre.md).

## Arborescence

| Chemin | Contenu |
|---|---|
| `src/app/(app)/` | écrans (un dossier par module) |
| `src/app/api/` | routes API : session, documents PDF, pièces, imports, synchronisation des indices, API externe `v1` |
| `src/lib/` | règles métier sans accès aux données (calculs, contrôles, formats), testées unitairement |
| `src/services/` | accès aux données : `*-admin.ts` côté serveur (Admin SDK), `firestore.ts` pour les référentiels côté navigateur |
| `src/components/` | composants d'interface (shadcn/ui, Tailwind) |
| `src/ai/` | lecture des contrats en PDF (Genkit) |
| `functions/` | Cloud Functions planifiées `indices-sync` et `notifications-rappels` (construites par `npm run functions:build`) |
| `scripts/` | reprises de données, démo, déploiement des fonctions |
| `tests/` | tests unitaires (`*.test.ts`) et de bout en bout sur émulateur (`*-flow.test.ts`) |
| `docs/` | documentation fonctionnelle et technique |
| `firestore.rules`, `storage.rules`, `firestore.indexes.json` | règles de sécurité et index, déployés avec la CLI Firebase |

## Configuration

Variables du service Cloud Run (modèle : `.env.example`). La configuration web Firebase est lue **à l'exécution** et
transmise au navigateur par `/api/firebase-config` : la même image sert tous les environnements.

| Variable | Rôle | Obligatoire |
|---|---|---|
| `NEXT_PUBLIC_FIREBASE_API_KEY`, `_AUTH_DOMAIN`, `_PROJECT_ID`, `_STORAGE_BUCKET`, `_MESSAGING_SENDER_ID`, `_APP_ID` | configuration de l'application web Firebase (console › Paramètres du projet), publique | oui |
| `ADMIN_EMAILS` | e-mails toujours administrateurs, séparés par des virgules | oui |
| `CRON_SECRET` | jeton des appels planifiés (`Authorization: Bearer …`), Secret Manager | oui |
| `NOTIFICATIONS_EXPEDITEUR`, `NOTIFICATIONS_DOMAINES`, `NOTIFICATIONS_URL_APPLICATION` | boîte d'envoi, domaines internes autorisés, adresse de l'application ([notifications](docs/notifications.md)) | non |
| `ENERGIE_BQ_PROJET`, `ENERGIE_BQ_MOIS`, `ENERGIE_BQ_VUE_*` | lecture BigQuery des factures d'énergie ; sans `ENERGIE_BQ_PROJET`, lecture désactivée ([énergie](docs/contrats-energie.md)) | non |
| `GEMINI_API_KEY`, `GEMINI_MODELE` | lecture des contrats par l'IA | non |
| `RECHERCHE_ENTREPRISES_URL` | API du répertoire des entreprises (défaut : `recherche-entreprises.api.gouv.fr`) | non |
| `FIREBASE_STORAGE_BUCKET` | bucket d'archivage s'il diffère de `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` | non |

Le serveur s'authentifie avec le **compte de service du service Cloud Run** (identifiants par défaut) : ni clé JSON
ni secret de base de données. En local seulement : `GOOGLE_APPLICATION_CREDENTIALS` ou `FIREBASE_SERVICE_ACCOUNT_KEY`.

Le paramétrage métier (sociétés, agences, secteurs, TVA, activités, conditions de paiement, règles de révision,
indices et leur reprise automatique, modèles de mail…) se saisit dans l'application, module Paramétrage.

## Prérequis d'accès

| Compte de service | Sert à | Rôles |
|---|---|---|
| `sa-cf-zenergya-run` | exécuter le service Cloud Run | `roles/datastore.user`, `roles/firebaseauth.admin`, `roles/secretmanager.secretAccessor`, `roles/storage.objectUser` (bucket Firebase) ; `roles/bigquery.jobUser` sur `ENERGIE_BQ_PROJET` et `roles/bigquery.dataViewer` sur les vues lues, si la lecture énergie est activée |
| `sa-cf-deployer` | déployer depuis la CI | `roles/run.admin`, `roles/iam.serviceAccountUser`, `roles/cloudbuild.builds.editor`, `roles/artifactregistry.writer` |
| `indices-sync`, `indices-planificateur` | fonction des indices et son déclenchement | `roles/datastore.user` ; invocateur de la fonction (posé par `scripts/indices-deployer.sh`) |
| `notifications-rappels`, `notifications-planificateur` | fonction des rappels et son déclenchement | idem (`scripts/notifications-deployer.sh`) |

Côté Firebase : inscription libre désactivée (Authentication › Paramètres › Actions utilisateur), adresse du service
Cloud Run dans les **domaines autorisés**, et une fiche *Utilisateurs* par collaborateur, avec l'e-mail exact de son
compte de connexion.

## Environnements et déploiement

| Branche | Projet GCP / Firebase | Usage |
|---|---|---|
| `dev` | `fr-sde-ved-venf-dev` | version de test |
| `main` | à définir | production |

L'application est construite à partir du `Dockerfile` (Next.js `standalone`, Node 20, utilisateur non root, port 8080)
et déployée sur le service Cloud Run `zenergya`. Détails, variables et premier déploiement :
[docs/deploiement-cloud-run.md](docs/deploiement-cloud-run.md).

Une seule fois par projet, et **après** le déploiement de l'application (voir [docs/securite.md](docs/securite.md)) :

```bash
npx firebase-tools@14 deploy --only firestore:rules,firestore:indexes,storage --project <projet>
PROJET=<projet> REGION=europe-west9 ./scripts/indices-deployer.sh          # --essai : affiche sans exécuter
PROJET=<projet> REGION=europe-west9 ./scripts/notifications-deployer.sh
```

Puis planifier `POST https://<service>/api/sites/amounts` chaque nuit (en-tête `Authorization: Bearer <CRON_SECRET>`).

## Exécution locale

Node 22 (`nvm use 22`).

```bash
npm install
cp .env.example .env.local      # configuration web Firebase, identifiants Admin SDK, ADMIN_EMAILS
npm run dev                     # http://localhost:9002
```

Sans projet Firebase, **démo** sur émulateurs avec un jeu de données fictif effacé à l'arrêt :
`npm run demo` (données complètes) ou `npm run demo:vierge` (paramétrage et comptes seulement), puis
http://localhost:3100, mot de passe des comptes de test `Demo-Zenergya-2026`. Voir [docs/demo.md](docs/demo.md)
(Cloud Shell : lancer depuis `/tmp`, `/home` est trop petit).

## Tests

| Commande | Contenu |
|---|---|
| `npm run typecheck` | typage TypeScript |
| `npm test` | tests unitaires des règles métier (montants, révision, P1, imports, périmètre…) |
| `npm run test:billing` | parcours complets sur émulateurs Firestore et Storage (facturation, avoirs, imports, indices, notifications…) ; Java requis |
| `npm run test:rules` | règles de sécurité Firestore (émulateur) |

À lancer avant chaque fusion.

## Reprises et outils

| Commande | Usage |
|---|---|
| `scripts/reprise-cmi/` | reprise CMI : fichiers d'import et rapport, à blanc, puis vérification sur émulateur ([docs/reprise-cmi.md](docs/reprise-cmi.md)) |
| `npm run p1:reprise`, `npm run releves:reprise`, `npm run affaires:reprise`, `npm run analytique:reprise` | reprises ciblées : simulation par défaut, écriture avec `-- --apply` |
| `npm run codes:attribuer` (`-- --apply`) | codes des sites `SIT-00001` et compteurs `CPT-00001` (immuables) |
| `npm run montants:prestations`, `npm run releves:normaliser`, `npm run liens:verifier` | contrôles et remises en forme des données |
| `npm run demo:extraction` | extraction Excel des tables de la démo |

Les imports réguliers (clients, contrats, sites, prestations, contacts, compteurs, relevés) se font dans l'application,
module Imports, à partir des modèles CSV ou Excel ([docs/imports.md](docs/imports.md)).

## Points ouverts

- Dépôt de référence : migration de GitHub vers le groupe GitLab `veolia.com/vef/venf`, avec une CI de déploiement
  sur le modèle des projets venf (`dev` → `fr-sde-ved-venf-dev`).
- IA : Vertex AI n'est pas ouvert dans l'organisation ; la lecture des documents passera par l'API Secure GPT
  (aujourd'hui Gemini par clé d'API).
- Notifications : mode `simulation` par défaut ; le transport de messagerie reste à brancher.
- Traçabilité : règle TTL de conservation du journal à créer dans chaque projet ([docs/tracabilite.md](docs/tracabilite.md)).
- Indice PEG : cnr.fr bloque la lecture automatique ; saisie ou import en attendant une autre source.
- Connexion Google Drive (documents des contrats) : après le déploiement Cloud Run.
