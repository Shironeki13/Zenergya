# Export comptable

Envoi des factures émises et des avoirs vers l'outil comptable, quel qu'il soit, sans jamais envoyer deux fois la
même pièce.

## Profils d'export (Paramétrage › Export comptable)

Un profil décrit le fichier attendu par l'outil comptable (module Paramétrage ou administrateur) :

- **Fichier** : délimité (séparateur `;` `,` tabulation `|`) ou à positions fixes ; encodage UTF-8 (avec ou sans BOM)
  ou ANSI (Windows-1252) ; ligne d'en-tête ; fin de ligne Windows ou Unix ; format des dates (`JJ/MM/AAAA`,
  `AAAAMMJJ`…) ; séparateur décimal ou montants en centimes ; texte entre guillemets ; modèle du nom de fichier
  (`{societe}`, `{du}`, `{au}`, `{lot}`, `{date}`).
- **Contenu** : une ligne par écriture (client, produits, TVA) ou une ligne par pièce ; produits regroupés par compte,
  par compte et analytique, ou une écriture par ligne de facture ; codes du sens (D / C) et du type de pièce ; modèle du
  libellé (`{type}`, `{numero}`, `{client}`, `{contrat}`, `{periode}`) ; analytique obligatoire ou non.
- **Comptes** : journaux des ventes et des avoirs ; compte client et compte auxiliaire (code client, réf. externe du
  client, ou aucun) ; compte de produit par activité (sinon par défaut) ; compte de TVA collectée par taux (sinon par
  défaut).
- **Colonnes** : liste ordonnée, chacune remplie par un champ (journal, dates, n° de pièce, comptes, libellé, débit,
  crédit, montant signé ou absolu, sens, taux de TVA, montants HT / TVA / TTC de la pièce, codes analytiques client,
  contrat, prestation, site, activité, client, contrat, société, période, factures d'origine d'un avoir, n° de lot…)
  ou par une valeur fixe ; largeur (positions fixes) ou longueur maximale.
- **Sociétés** : un profil peut être réservé à certaines sociétés.

L'éditeur montre en direct le fichier produit pour une facture exemple (P1 à 5,5 %, P2 à 20 %) et ses anomalies.

## Écritures

Pour chaque pièce : le client au débit (TTC), les produits au crédit (HT), la TVA au crédit par taux. Les avoirs,
enregistrés en négatif, donnent les écritures inverses. Les produits sont ajustés au centime sur le HT de la pièce
(arrondis des lignes). Logique : `src/lib/comptabilite/export.ts`.

## Export (Facturation › Export comptable)

- Sous-module **Facturation › Export comptable**.
- Choix du profil, de la société et de la période (jour de la pièce, heure de Paris). Seules les pièces **jamais
  exportées** sont proposées : factures numérotées (sans les proformas) et avoirs, dans le périmètre de l'utilisateur.
- Contrôles bloquants : écritures équilibrées, HT + TVA = TTC, comptes présents, compte auxiliaire, analytique si
  exigée. L'export est refusé tant qu'une pièce est en anomalie.
- L'export crée un **lot** `EXC-AAAA-0001` (collection `exportsComptables`) : auteur, date, période, société, profil
  figé, pièces, totaux, fichier (archivé dans Cloud Storage `exports-comptables/…`, empreinte SHA-256).
- Chaque pièce reçoit `comptabilite: { lotId, lotNumero, exporteLe, par }`. Le marquage se fait par transactions :
  une pièce déjà marquée par un autre export simultané annule tout l'export (pièces démarquées, lot « abandonné »).
- Le fichier d'un lot est re-téléchargeable à l'identique (archive, sinon régénéré depuis le profil figé).
- Listes des factures et des avoirs : colonne et filtre « Compta » ; fiche de la facture : date et lot d'export.

## Ré-export (administrateurs)

Un administrateur peut **annuler un lot** exporté, avec un motif obligatoire : ses pièces ne sont plus marquées et
repartent au prochain export. L'annulation est gardée sur le lot (`annulation`) et sur chaque pièce
(`comptabiliteAnnulations`) ; le lot et les profils sont aussi tracés dans le journal des modifications.
À ne faire que si le fichier n'a pas été intégré, ou après sa suppression dans l'outil comptable.

## À venir : cadrage

Import d'un extrait comptable (grand livre ou balance clients) décrit par un profil, et rapprochement par n° de
pièce : émises non exportées, exportées non trouvées en comptabilité, écarts de montant, pièces comptables inconnues.
Les lots et leurs totaux servent de base à ce rapprochement.
