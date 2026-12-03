# Pièces jointes aux factures

Certains clients publics (ex. Ville de Marseille) attendent la facture **accompagnée** de pièces : bon de commande signé,
fiche de révision, récapitulatif par bâtiment. Le PDF d'une facture émise n'étant jamais réécrit, les pièces sont
**déposées avant l'émission** et **figées** à l'émission.

## Dépôt

| Pièce | Où | Jointe à |
|---|---|---|
| Bon de commande | Fiche contrat › onglet Factures › Bons de commande / engagements (icône de dépôt) | Toute facture datée dans la période de l'engagement, pour les sites qu'il couvre (multi-site : un bon de commande par engagement des sites de la facture) |
| Annexe « toutes les factures » | Fiche contrat › onglet Factures › Pièces jointes aux factures | Toutes les factures du contrat |
| Annexe « période » | idem, avec dates | Factures dont la période facturée recoupe ces dates |
| Annexe « prochaine facture » | idem | La prochaine facture émise seulement (puis marquée « jointe à FA-… ») |

- Une annexe peut être réservée à un site (contrats « une facture par site »).
- Formats : PDF, PNG ou JPEG (l'image est convertie en PDF A4). PDF protégé par mot de passe refusé.
- Taille : **4 Mo par pièce visés** pour les flux (alerte au dépôt et dans l'aperçu), **10 Mo refusés** (limite Chorus Pro).
- Stockage : `contracts/{contrat}/pieces-factures/` ; dépôt et consultation par `/api/pieces-factures` (session et périmètre).

## Annexes générées

Option du contrat (carte « Pièces jointes aux factures ») : **fiche de révision des prix**, générée à l'émission et
jointe en premier (après la facture) quand une ligne est révisée. Elle reprend, par révision appliquée (règle, date,
coefficient) : la formule, le choix des indices, chaque indice (valeur de base et valeur retenue, avec leurs mois,
rapport), le calcul du coefficient avant et après arrondi, puis les lignes concernées (prix de base, prix révisé, impact).
Les valeurs sont celles figées sur les lignes à l'émission (`lineItem.revision`) ; la formule et l'arrondi viennent de
la règle (paramétrage). Consultable à la demande sur la fiche facture (bouton « Fiche de révision », proformas compris) :
`/api/documents/invoices/{id}/pieces?fiche=revision`. Code : `lib/billing/fiche-revision.ts`, `lib/pdf/fiche-revision.tsx`.

Option **récapitulatif par site** (jointe avant la fiche de révision, comme l'attend la Ville de Marseille) : par site
(n° de site = numéro libre du site, sinon son code) et par activité, forfait annuel HT de base (prix annuel de la
prestation ; à défaut extrapolé de la période, signalé par *), montant de la période au prix de base, forfait annuel
révisé, impact de la révision, total révisé HT et TTC de la période. Si un engagement juridique couvre la date de la
facture : montant HT et TTC du bon de commande (forfait révisé × mois / 12), TTC de chaque facture émise sur la période
du bon de commande (au-delà de 4 : les précédentes regroupées) et reste à facturer. En-tête : SIRET du client, marché,
contrat, engagement. À la demande : bouton « Récap. par site » de la fiche facture, `…/pieces?fiche=recap`.
Code : `lib/billing/recap-sites.ts`, `lib/pdf/recap-sites.tsx`.

## Transmission

Réglage du contrat :
- **Facture et pièces séparées** (défaut) : pièces jointes distinctes (Chorus Pro, flux RFE) ;
- **Un seul PDF** : la facture suivie des pièces, fusionnées à l'émission (`{numéro}_complet.pdf`). Alerte dans l'aperçu
  au-delà de 4 Mo, puis de 10 Mo.

## À l'émission

`archiveDocumentSafely('invoice', id)` archive le PDF puis appelle `joindrePieces` (jamais bloquant pour l'émission) :
1. sélection : bon de commande de l'engagement en vigueur à la date de la facture, puis annexes du contrat ;
2. copie de chaque pièce à côté du PDF archivé (`{numéro}_PJ{n}_{nom}.pdf`), empreinte SHA-256 vérifiée
   (une pièce modifiée depuis son dépôt est refusée) ;
3. `invoice.piecesJointes` (et `invoice.pdfFusionne` en mode « un seul PDF ») ; pièces ponctuelles marquées utilisées.

Idempotent : une facture déjà pourvue n'est pas retraitée. Les proformas n'ont pas de pièces.

Consultation : fiche facture (bandeau « Pièces jointes ») ; `/api/documents/invoices/{id}/pieces?n=1` ou `?fusion=1`.
L'aperçu de la page Facturation liste les pièces qui seront jointes, avec les alertes de taille.

## Révision « indices connus N mois avant »

Règle de révision en mode « Dernier indice publié » : champ **Connus N mois avant** (Paramètres › Règles de révision).
La date de référence (révision ou facture) recule de N mois ; l'indice retenu est le dernier publié à cette date.
Marseille : révision au 01/10, indices connus au 01/07 → N = 3 ; formule 0,15 + 0,6 × IMS/IMS₀ + 0,25 × BT50/BT50₀,
arrondi au millième supérieur (3 décimales, au supérieur).
