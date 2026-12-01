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
`revisions` (facultatif), par activité CMI : `{ "regle": "REV-MO", "indicesBase": "ICHT-IME=137,86@2025-09", "mois": 12,
"anniversaire": "01/10" }`. Le prix repris (déjà révisé par CMI) devient le prix de base, aux indices de base de la
dernière révision ; Zenergya révise ensuite à chaque date anniversaire.
Avec `"depuisBase": true`, c'est le montant de base CMI qui est repris, aux I0 du marché (acte d'engagement) : Zenergya
recalcule toutes les révisions depuis l'origine (`indicesBaseParLot` : I0 propres à un lot, par n° de lot). Les pièces de
la base marché de la contrathèque (liens Drive) sont reprises dans la colonne « Documents » de chaque contrat (lot).

**Vérifier** avant un import réel : `scripts/reprise-cmi/verifier.ts` importe les fichiers dans un Firestore d'essai
(émulateur) et calcule les échéances que la facturation proposerait à une date, pour les comparer à CMI. Avec `--existant`, le
paramétrage déjà présent est utilisé (par exemple, après `npm run demo:donnees`) au lieu d'un paramétrage minimal.

## Limites

- Révision : CMI n'a ni formule ni indices de base ; sans `revisions`, montant annuel actuel repris sans révision.
- Périodicités bimestrielle et quadrimestrielle : non gérées par Zenergya (signalées).
- P1 (1C, 1E, 1A, intéressement, €€) et intéressement P2 (2I) : hors de la première phase (signalés).
