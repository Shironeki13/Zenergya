# Analytique

Un code analytique par ligne vendue (et, à terme, achetée), pour suivre les ventes puis les marges par société, agence,
secteur, client, contrat, activité et site.

## Les codes

Un code par niveau, sans répéter société, agence ni secteur. Chaque ligne de facture porte les codes de tous ses
niveaux :

| Niveau | Code Zenergya | Source |
|---|---|---|
| Client | `CLI00012` | numéro du client (`CLI-00012`) |
| Contrat | `CTN00034` | numéro du contrat (`CTN-00034`) |
| Prestation | `CTN00034-P2` | **une par activité du contrat**, commune à tous ses sites |
| Site (option) | `CTN00034-P2-S045` | sous la prestation ; seulement si le contrat « descend au niveau site » (carte Analytique) |
| Affaire (travaux) | `AFF20260007` | numéro de l'affaire ; tient la place du contrat |

- **Code externe** (outil comptable, ex. eOTP SAP `68W2/…`) possible à chaque niveau : il remplace le code Zenergya
  **de ce niveau seulement** (pas d'héritage). Saisi sur la carte Analytique, ou importé : colonne « Analytique externe »
  (clients, contrats), « Analytique des prestations » des contrats (`P2 = 68W2/… | P3 = …`), « Analytique externe du
  site » des prestations (niveau site). Vide : retour au code Zenergya.
- **Axes** : société, agence et secteur (codes courts du paramétrage), client, contrat, activité, site. Ils ne sont pas
  dans les codes mais sur chaque ligne, pour les totaux. Ceux du contrat sont figés à sa première facture : un
  changement d'agence ou de secteur du client ne déplace pas ses ventes. **Réaffecter** (administrateur, fiche du
  contrat) : les axes suivent le référentiel actuel, avec un motif ; les anciens restent dans l'historique.

## Sur les factures

Chaque ligne de facture et d'avoir garde, à l'émission (`lineItems[].analytique`) : `codes` (client, contrat ou
affaire, prestation, site), `code` (le niveau le plus fin), le code Zenergya et le code externe de ce niveau, et les
axes. L'historique ne bouge pas : un code modifié ne vaut que pour les lignes suivantes. Les commandes d'achat et les
heures rattachées à un contrat et une activité portent les codes du client, du contrat et de la prestation ;
rattachées à une affaire, ceux du client et de l'affaire.

## Suivi

Facturation › **Suivi analytique** : ventes HT facturées sur une période (factures − avoirs), totalisées jusqu'à l'axe
choisi (société › agence › secteur › client › contrat › activité › site), export CSV.

## Reprise de l'existant

`npm run analytique:reprise` (simulation), puis `-- --apply` : fige les axes des contrats et pose l'analytique sur les lignes des factures et avoirs déjà émis (aux codes d'aujourd'hui), sans toucher
aux montants, numéros ni PDF archivés.

## Travaux : l'affaire

Pour les travaux, l'objet analytique est l'**affaire** (une par devis accepté, P5 comme P6), pas la prestation : son
code est son numéro court (`AFF20260007`), avec celui du client (et du contrat lié) sur chaque ligne.

- Les axes sont ceux des contrats : ventes (et marges) se totalisent ensemble par société, agence, secteur et client. Dans le suivi, l'affaire tient la place du contrat (axe « Contrat ou affaire ») ; l'activité est
  `P5` ou `P6` ; si les travaux dépendent d'un contrat, il est gardé comme axe (`contratLie`).
- **P5** : l'affaire est créée à l'acceptation du devis ; il se facture directement (acompte, solde, totalité).
  **P6** : l'affaire se crée depuis le devis accepté quand on choisit la facturation par situations (retenue de
  garantie).
- **Devis complémentaire** : à l'acceptation (ou depuis le devis accepté), « rattacher à une affaire existante » du
  même client : même code, budget cumulé ; ses lignes rejoignent le marché (à 0 % d'avancement pour une affaire par
  situations).
- **Budget prévu** de l'affaire : somme de ses devis — prix de vente, déboursé par nature (fournitures, main-d'œuvre,
  sous-traitance, divers ; les ouvrages sont ventilés par nature de leurs composants), heures, marge prévue.
- Les axes sont **figés à la création** de l'affaire ; un **code externe** peut remplacer son numéro (fiche de
  l'affaire). Chaque ligne des factures de l'affaire (acompte, solde, situation) le porte.
- Reprise : `npm run affaires:reprise` (simulation), puis `-- --apply` : crée l'affaire des devis P5 acceptés qui n'en
  ont pas, complète les affaires antérieures (devis, budget, analytique) et pose l'analytique sur leurs factures.

Code : `src/lib/projects/affaire.ts`, `src/services/projects-admin.ts`, `src/components/projects/affaire-synthese.tsx`,
`src/components/quotes/project-panel.tsx`.

## Ventes, achats, marge

Les **commandes d'achat** (ligne par ligne, code figé à la soumission : `commandes.md`) et les **heures** des
techniciens (code et coût horaire figés à la saisie : `heures.md`) portent le même code que les ventes.

- **Facturation › Suivi analytique** : sur une période, ventes HT (factures − avoirs), achats (lignes des commandes
  engagées à leur date, heures à leur coût interne) et marge, totalisés jusqu'à l'axe choisi. Les achats ne sont pas
  affectés à un site : au niveau « site » ils apparaissent en « non affecté ».
- **Affaires de travaux** : rentabilité par affaire, par nature — voir `rentabilite.md`.

Code : `src/lib/analytique.ts` (logique pure), `src/services/analytique-admin.ts`, `src/lib/analytique-actions.ts`,
`src/components/analytique/analytique-card.tsx`, `src/app/(app)/billing/analytique/page.tsx`.
