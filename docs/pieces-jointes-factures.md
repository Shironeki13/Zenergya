# Pièces jointes aux factures

Certains clients publics (ex. Ville de Marseille) attendent la facture **accompagnée** de pièces : bon de commande signé,
fiche de révision, récapitulatif par bâtiment. Le PDF d'une facture émise n'étant jamais réécrit, les pièces sont
**déposées avant l'émission** et **figées** à l'émission.

## Dépôt

| Pièce | Où | Jointe à |
|---|---|---|
| Bon de commande | Fiche contrat › Facturation électronique › engagement juridique (icône de dépôt) | Toute facture datée dans la période de l'engagement |
| Annexe « toutes les factures » | Fiche contrat › Facturation électronique › Pièces jointes aux factures | Toutes les factures du contrat |
| Annexe « période » | idem, avec dates | Factures dont la période facturée recoupe ces dates |
| Annexe « prochaine facture » | idem | La prochaine facture émise seulement (puis marquée « jointe à FA-… ») |

- Une annexe peut être réservée à un site (contrats « une facture par site »).
- Formats : PDF, PNG ou JPEG (l'image est convertie en PDF A4). PDF protégé par mot de passe refusé.
- Taille : **4 Mo par pièce visés** pour les flux (alerte au dépôt et dans l'aperçu), **10 Mo refusés** (limite Chorus Pro).
- Stockage : `contracts/{contrat}/pieces-factures/` ; dépôt et consultation par `/api/pieces-factures` (session et périmètre).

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

## Suite prévue

- Annexes générées : fiche de révision, récapitulatif par site.
- Engagement, commande et imputation budgétaire par site ; révision « indices connus N mois avant ».
