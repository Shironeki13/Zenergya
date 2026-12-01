# Reprise des données CMI

Outil de reprise, **à blanc** : à partir des exports existants, il produit les fichiers d'import de Zenergya et un
rapport ; rien n'est écrit dans Zenergya. Code : `scripts/reprise-cmi/`.

## Sources (lecture seule)

| Source | Contenu utilisé |
|---|---|
| Classeur « Contrats CMI » (onglet au choix) | une ligne par site et par activité : activité, terme, périodicité, dates, montant annuel, montant de base, % d'augmentation, eOTP, payeur, règlement |
| Classeur « Clients CMI » | fiches des clients et des sites : adresse, SIRET, payeur, famille |
| Base contrathèque (onglet « 1. Commerce ») | bases marché : privé/public, typologie, représenté par, dates, montants de base, contacts, liens des documents |
| BigQuery `Facturesclient_CMI` | par n° de contrat et activité : fin de la dernière période facturée, taux de TVA constaté |

`./scripts/reprise-cmi/sources.sh <dossier> <payeur> [onglet] [nom du payeur]` télécharge les sources (compte gcloud).

## Lecture des données CMI

- le « client » CMI est le plus souvent un **site**, le « client payeur » le **client** ; un même client peut avoir
  plusieurs n° de payeur (13 HABITAT : 5300, 3240, 3230) : les lignes sont prises par n° et par raison sociale ;
- un « contrat » CMI = une **prestation** (site × activité) ; le **contrat** Zenergya est le marché / lot (libellé,
  racine du code eOTP, rapproché de la base marché de la contrathèque par le n° de lot) ;
- « date début / fin contrat » des factures = **période facturée** : la prestation démarre dans Zenergya le lendemain
  de la dernière période facturée (rien n'est refacturé) ;
- TVA : celle constatée sur les factures ; un taux entre 10 et 20 % est une TVA mixte, reprise en **ventilation**
  (12 % → 80 % à 10 %, 20 % à 20 %) à confirmer.

## Lancer

```bash
npx tsx scripts/reprise-cmi/lancer.ts <sources> <payeur> "<nom du client>" <sortie> [correspondances.json]
```

Sorties : `1-Clients.xlsx`, `2-Contrats.xlsx`, `3-Sites.xlsx`, `4-Prestations.xlsx` (modèles d'import, liens par
« Réf. externe » : `CMI-<n°>`, racine eOTP) et `rapport.md` (à compléter, à vérifier, pour information). Sans
fichier de correspondances, `correspondances.modele.json` est écrit : société, agence, secteur, responsable de
facturation, codes des conditions de paiement, de TVA, des termes, périodicités et activités de Zenergya.
`typeClient` (« Public » / « Privé ») et `typologie`, facultatifs, priment sur la contrathèque.
`revisions` (facultatif), par activité CMI : `{ "regle": "P2-ICHT", "indicesBase": "ICHT-TS@2022-10", "mois": 12,
"anniversaire": "01/01", "depuisBase": true }`. La révision est posée sur chaque contrat (lot), colonne « Révisions », et
héritée par ses prestations ; l'indice de base est désigné par son code et son mois, la valeur est lue dans les indices
paramétrés de Zenergya. `indicesBaseParLot` : I0 propres à un lot (n° de lot → « CODE@AAAA-MM »). Avec `depuisBase`, le
montant de base CMI est repris et Zenergya recalcule les révisions depuis l'origine ; sinon, le prix actuel (déjà révisé)
sert de prix de base, aux indices de la dernière révision. Les pièces de
la base marché de la contrathèque (liens Drive) sont reprises dans la colonne « Documents » de chaque contrat (lot).

**Vérifier** avant un import réel : `scripts/reprise-cmi/verifier.ts` importe les fichiers dans un Firestore d'essai
(émulateur) et calcule les échéances que la facturation proposerait à une date, pour les comparer à CMI. Avec `--existant`, le
paramétrage déjà présent est utilisé (par exemple, après `npm run demo:donnees`) au lieu d'un paramétrage minimal.

## Limites

- Révision : CMI n'a ni formule ni indices de base ; sans `revisions`, montant annuel actuel repris sans révision.
- Périodicités bimestrielle et quadrimestrielle : non gérées par Zenergya (signalées).
- P1 (1C, 1E, 1A, intéressement, €€) et intéressement P2 (2I) : hors de la première phase (signalés).
