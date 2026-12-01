# Facturation : numérotation, avoirs et arrondis

## Facturation des contrats : échéancier des prestations

Calcul : `src/lib/billing/contract-billing.ts` (partagé par le serveur, la facturation groupée et le calendrier de
la fiche site) ; préparation : `src/services/contract-billing-admin.ts`.

- **Éléments facturés** : chaque prestation active d'un site piloté par ses prestations ; pour un site sans
  prestation, chaque montant saisi (site × activité).
- **Périodicité** (mensuel, trimestriel, semestriel, annuel) : celle de la prestation, sinon celle du site, sinon
  l'échéancier du contrat. Les périodes sont **calées sur le début du contrat** : toutes les prestations d'un
  contrat partagent les mêmes bornes. Une périodicité inconnue ou absente bloque (pas d'annuel supposé).
- **Terme** : **à échoir** (facturable dès le premier jour de la période) ou **échu** (facturable le lendemain de
  sa fin) ; celui de la prestation, sinon du site, sinon à échoir (signalé dans la facturation groupée). Un terme
  illisible bloque.
- **Une facture par contrat** regroupe toutes les échéances facturables à la date demandée (date de facture, ou
  « facturer jusqu'au » en facturation groupée, ce qui permet d'anticiper un terme à échoir) : rattrapage compris,
  une ligne par échéance avec sa période et son terme.
- **Résiliation** : une résiliation validée arrête la facturation à sa **date d'effet** (incluse) si elle précède la
  fin du contrat ; la dernière échéance est proratisée. Le contrat « Résilié » reste dans la facturation groupée et le
  suivi jusqu'à cette date, puis un an encore pour le reliquat ; dans le prévisionnel et la simulation de révision,
  jusqu'à cette date seulement. Au-delà, un reliquat se facture depuis la facturation manuelle du contrat. Calcul :
  `finFacturation` (`contract-billing.ts`), `src/lib/billing/contrats-facturables.ts`.
- **Prorata au jour près** : une échéance raccourcie (début ou fin de prestation ou de contrat en cours de période)
  est facturée au prorata des jours sur la période pleine (« prorata 17/31 j »).
- **Déjà facturé** : chaque ligne porte l'élément facturé et sa période ; les factures et proformas non annulés
  comptent, les factures annulées par avoir ne comptent pas (leurs échéances redeviennent facturables). Les
  factures antérieures à l'échéancier (sans ce détail) comptent par site et activité jusqu'à leur fin de période.
- **Pas de double facturation** : la facture n'est enregistrée que si le contrat n'a pas été facturé depuis la
  préparation (version de facturation du contrat vérifiée dans la transaction qui attribue le numéro).
- **TVA par ligne** : celle de la prestation, sinon la **TVA par défaut de l'activité** ; aucun taux supposé (une
  TVA manquante bloque la facture et liste les lignes concernées). Totaux et ventilation **par taux**.
- **Échéance de paiement** : conditions du contrat, sinon du client (délai en jours, éventuellement fin de mois) ;
  sans condition : 30 jours. Plafonds légaux contrôlés au paramétrage (60 jours, ou 45 jours fin de mois). Un
  proforma converti a son échéance recalculée à sa date d'émission.
- **Facturation groupée** : un aperçu par contrat (nombre d'échéances, périodes, HT, TVA, avertissements) calculé
  comme la facture ; contrats en erreur signalés et non sélectionnables.
- **Fiche site** : le calendrier de facturation d'une prestation montre ses échéances (période, date à partir de
  laquelle elle est facturable, montant HT) et la facture qui couvre chacune.

À paramétrer avant de facturer : TVA par défaut de chaque activité, délai de chaque condition de paiement, et sur
les prestations leur périodicité et leur terme (fiche site ou import des prestations, colonnes « Périodicité » et
« Terme »).

### Ventilation de TVA (immeuble mixte)

Une prestation au forfait peut répartir son prix global en **quote-parts** soumises à des taux différents, par exemple
70 % « habitation » à 10 % et 30 % « commerces » à 20 % (fiche site › prestation › TVA › « Ventiler en quote-parts », ou
colonne « Ventilation TVA » de l'import : `TVA10=70 (habitation); TVA20=30 (commerces)`). Renseignée, elle remplace le
taux simple.

- Au moins deux quote-parts, deux décimales au plus, total de 100 %, taux connus et distincts ; sinon la prestation
  est refusée à la facturation avec le motif.
- Chaque échéance est calculée comme d'habitude (prorata, révision), puis répartie : une ligne de facture par
  quote-part, avec la quote-part dans le libellé. L'arrondi est calé (plus grands restes) pour que la somme des lignes
  soit exactement l'échéance.
- En facturation multi-site, une quote-part rejoint la ligne du même taux et de la même activité des autres sites.
- L'échéance reste une seule échéance à cocher ; le suivi du facturé et le contrôle avant émission la comptent une fois.
- Réservée aux forfaits : pas sur le P1 calculé (acompte, compteur, DJU) ni sur la refacturation €€.
- Un changement de quote-part s'applique aux échéances restant à facturer ; les factures émises ne changent pas.

Calcul : `src/lib/billing/ventilation-tva.ts`.

### Révision des prix

Calcul : `src/lib/billing/revision.ts`.

- **Source unique : la prestation** (règle de révision, valeurs de base I0 avec leur mois, calendrier). Sans règle :
  prix ferme. Les révisions saisies sur un site sans prestation ne sont pas appliquées (signalé).
- **Calendrier** : révision tous les 12 mois (ou 6, 3, 1) à la date anniversaire de la prestation (JJ/MM ; par
  défaut le jour du début du contrat). Le prix de base s'applique jusqu'à la première révision qui suit le début du
  contrat, sauf « révisé dès le début ». Une échéance qui chevauche une date de révision est coupée en deux lignes.
- **Indices datés** : à une révision du mois M, chaque indice vaut la moyenne des « Moyenne » mois consécutifs qui
  finissent « Décalage » mois avant M (règle de révision, Paramétrage : par défaut 3 mois finissant le mois
  précédent). Les indices calculés sont évalués par leur formule. Un mois manquant ou une valeur de base absente
  bloque la facture (aucun coefficient supposé).
- **Coefficient** : prix ferme = 1 ; Σ coeff × In/I0 ; a + b × Σ coeff × In/I0 ; arrondi à « Décimales » (4 par
  défaut).
- **Facture** : chaque ligne révisée porte le montant avant révision, le coefficient, la date de révision et les
  indices utilisés (mois, valeur, base), imprimés dans son libellé.
- **Figé une fois facturé** : le coefficient d'une révision déjà facturée est réutilisé pour les échéances suivantes
  de la même révision ; une correction d'indice publiée après coup ne change ni le passé ni la suite de la période.

### Acomptes P1 et régularisation

Calcul : `src/lib/billing/contract-billing.ts` (`acompteP1`), `src/lib/billing/p1-regularisation.ts` ; écran
Facturation → Régularisation P1.

- **Acompte P1** : mode de facturation d'une prestation P1 (fiche site, « Facturation du P1 »). À chaque échéance
  (périodicité et terme de la prestation), montant = pour chaque mois couvert (au prorata de ses jours) quantité
  annuelle × part du mois × prix révisé P1 du mois (indice reporté : prix provisoire). Par usage :
  - **chauffage** : quantité « Quantité annuelle des acomptes » du site, sinon somme des cibles NB de ses postes
    (MWh) ; « Répartition des acomptes P1 » du contrat (ex. saison de chauffe) ; prix de base du site × formule P1
    chauffage ;
  - **ECS** (prestation P1 de type ECS) : « Volume annuel des acomptes ECS » du site (m³) ; « Répartition des
    acomptes ECS » du contrat (en général linéaire) ; prix de base ECS du site × formule P1 ECS.
  Les autres types P1 (eau froide, autre) ne se facturent pas en acompte. Le montant annuel de la prestation est ignoré, la révision des prestations ne
  s'applique pas (le prix est déjà révisé). Le détail mensuel est conservé sur la ligne. Facturation globale non
  prise en charge pour les acomptes.
- **ECS au relevé** (prestation P1 de type ECS, « Au relevé ») : facturée **chaque mois, à terme échu**, sur les
  relevés des compteurs ECS (le compteur de la prestation, sinon les compteurs d'usage « ECS » du paramétrage P1,
  au m³). Volume du mois = index du dernier relevé du mois − index du dernier relevé facturé (à défaut, dernier
  relevé antérieur au mois), compteur par compteur. Prix au m³ : paramétrage P1 (prix de base ECS du site ×
  formule P1 ECS) ou prestation (prix unitaire × sa formule de révision), × coefficient de prix facultatif. La
  ligne indique compteurs, relevés (dates, index, relevé estimé), volume et prix. Bloquant : relevé du mois
  manquant, index en baisse (changement ou remise à zéro du compteur), compteur pas au m³, périodicité non
  mensuelle, terme à échoir. Un relevé facturé est **figé** : une correction passe par un avoir.
- **Relevés écrits par le serveur seulement** (écran de saisie, import, API ; règle Firestore) : un relevé repris dans
  une facture, un intéressement ou une régularisation garde son index, sa date et son type (commentaire libre, pas
  de suppression) ; un nouveau relevé ne se date pas avant le dernier relevé facturé du compteur. L'écran signale
  les relevés figés et la période facturée.
- **Répartition « mois calendaire »** (option de la prestation au compteur, « Consommation du mois » ; colonne
  « Répartition de la consommation » de l'import) : au lieu de prendre toute la consommation entre le dernier relevé
  facturé et le dernier relevé du mois, la consommation entre deux relevés consécutifs est **étalée uniformément sur
  ses jours** (du jour du premier relevé à la veille du second) et chaque mois prend la part de ses jours, au prix du
  mois. Conséquences : un mois sans relevé se facture ; un mois ne se facture que lorsqu'un relevé **postérieur à sa
  fin** est connu (le blocage dit lequel est attendu) ; un index au premier jour facturé ou avant est exigé ; les mois
  partiels se traitent jour par jour, sans méthode de prorata. L'annexe liste, pour chaque mois, les intervalles
  utilisés (dates, index, jours pris sur jours de l'intervalle, volume). Tous les relevés qui ont servi sont figés, y
  compris celui d'après la fin du mois, et aucun relevé ne s'ajoute dans un intervalle déjà réparti. Le premier mois
  facturé ainsi repart du dernier relevé déjà facturé au relevé à relevé ; le retour au relevé à relevé est ensuite
  refusé. Défaut : relevé à relevé (rien ne change pour les prestations existantes). C'est la méthode du moteur P1.
  **Chauffage** : la part de l'intervalle située dans la **saison de chauffe** du site (allumage et arrêt compris) se
  répartit aux **DJU** de chaque jour (un intervalle d'octobre à janvier ne consomme pas autant en octobre qu'en
  décembre), celle hors saison aux jours ; un compteur d'ECS déduit de la formule de NC reste aux jours. Sans DJU pour
  un jour de l'intervalle, sans DJU dans la saison ou sans saison saisie, tout l'intervalle se répartit aux jours ;
  l'annexe dit la base retenue (jours, ou DJU pris sur DJU de l'intervalle).
  **Hors saison de chauffe** (option de la prestation, « Consommation hors saison de chauffe ») : facturée (défaut),
  ou **non facturée** — ce que le compteur mesure avant l'allumage et après l'arrêt est alors écarté comme « autres
  usages », pour tous les compteurs de la prestation ; la ligne et l'annexe donnent le volume écarté. C'est la règle
  du moteur P1 (seule la consommation de la saison de chauffe est du chauffage). Les dates d'allumage et d'arrêt de
  la saison sont alors obligatoires : sans elles, la facture bloque.
- **Relevés en double le même jour** (index différents) : un seul compte, pour la facturation au compteur comme pour
  les alertes — **le plus proche du relevé précédent** ; en tête de série, du relevé suivant ; sans voisin, le plus
  grand. Un relevé qui porte un changement de compteur l'emporte. Un index à zéro saisi par erreur le même jour que le
  bon est ainsi écarté au lieu de créer une consommation fantôme. C'est une règle de vraisemblance : elle choisit pour
  pouvoir calculer, sans rien corriger ; la ligne de facture, l'annexe et l'alerte « Relevés contradictoires » nomment
  les index et celui qui est retenu. Le relevé écarté se corrige ou se supprime à la source.
- **Passage par zéro** : si la **capacité** du compteur est déclarée (paramétrage P1 du compteur : index maximal avant
  retour à zéro), un index en baisse sans changement de compteur est facturé « index + capacité − index précédent » ;
  la ligne et l'annexe le disent, et l'alerte « index en baisse » ne se déclenche pas. Sans capacité déclarée, la
  facturation bloque. Un index précédent supérieur à la capacité est refusé (capacité à corriger).
- **Changement de compteur** : il se déclare sur le relevé du jour (case « Le compteur a été changé ce jour-là » ;
  colonnes « Index de dépose » et « Index de pose » de l'import et de l'API). Le relevé porte l'index de **dépose** de
  l'ancien compteur et l'index de **pose** du nouveau ; son index est celui du nouveau compteur. Consommation depuis
  le relevé précédent = (dépose − relevé précédent) + (index − pose). Les deux index sont obligatoires, jamais
  supposés. La facture et son annexe citent le changement. Un index en baisse **sans** changement déclaré bloque
  toujours la facturation au compteur. Dans une période déjà facturée, un changement ne se déclare, ne se modifie ni
  ne se retire.
  Pas de régularisation de consommation pour l'ECS au relevé (déjà au réel) : sur ces sites, la régularisation ne
  porte que sur le chauffage (réel par usage « chauffage » ; un réel total est refusé).
- **P1 dû importé** (facultatif, quand le dû est établi hors de Zenergya) : import « P1 dû » (site, mois, montant P1 HT, usage), collection `p1Reel` écrite
  par le serveur. Usage vide : total du mois (`p1_facturation_site`) ; « chauffage » ou « ECS » : réel par usage
  (`p1_facturation_chauffage`, `p1_facturation_ecs`). Un mois déjà régularisé ne change plus.
- **Régularisation** (contrat, période) : par site, réel − acomptes facturés (factures non annulées) — au total (une
  ligne, possible seulement si les acomptes chauffage et ECS ont la même TVA) ou par usage (une ligne par usage, à
  sa TVA ; mélanger total et usages sur une période est refusé) ; plus les
  intéressements calculés dont la saison finit dans la période. Lignes positives : une facture ; négatives : un
  **avoir de régularisation** qui n'annule pas les factures d'acompte. Un mois facturé en acompte sans réel bloque ;
  un mois déjà régularisé ne se régularise pas deux fois ; les mois régularisés ne sont plus facturés en acompte.
- L'aperçu de la facturation groupée est calculé au serveur, exactement comme la facture (acomptes compris).

## Adressage : facturé, représentant, payeur

Le **facturé** est toujours le client : son nom, son SIRET et sa TVA figurent sur la facture, et c'est lui qui porte
le compte client, la numérotation et l'analytique. Deux champs de sa fiche changent l'adressage :

- **Représenté par** (syndic d'une copropriété, mandataire) : la facture cite le représentant et part à **son
  adresse** ; l'adresse de la copropriété reste imprimée en lieu d'exécution.
- **Payeur** (quand un autre que le client règle, par exemple un comptable public) : il est mentionné sur la
  facture, avec son adresse et son SIRET. L'adresse du facturé ne change pas.

Ces champs portent un **nom** ; l'adresse vient de l'annuaire des **tiers** (collection `tiers`, serveur seulement),
rapproché par le nom sans tenir compte de la casse, des accents et de la ponctuation. Un tiers se saisit une fois et
sert à tous les clients qui le citent ; son renommage est reporté sur ces clients, et il ne peut pas être supprimé
tant qu'un client le cite. Un représentant sans fiche (ou sans adresse) est cité sur la facture, qui part alors à
l'adresse du client : la fiche client le signale.

L'adressage est résolu à la génération du PDF (`clientBlock`, `src/services/document-archive.ts`) : il est donc figé
dans la copie archivée à l'émission, et un changement de syndic ne modifie pas les factures déjà émises.
**Annuaire** (Clients et contrats › Syndics et payeurs) : les tiers enregistrés et les noms cités par des clients
sans fiche, ceux sans adresse en tête avec le nombre de clients concernés ; on y renseigne une adresse pour tous les
clients d'un coup. **Changement de syndic** : le dépôt propose les syndics connus et demande l'adresse d'un nouveau ;
à la validation, la fiche du tiers est créée ou complétée (une adresse déjà saisie n'est jamais écrasée).
**Avant émission** : la facturation manuelle signale un représentant ou un payeur sans adresse connue.

Calcul : `src/lib/billing/adressage.ts`. Non couvert : l'adresse de facturation électronique (celle du client).

### Encours et relances (Facturation › Encours et relances)

Les factures émises non payées sont regroupées par **interlocuteur de paiement** : le payeur du client s'il en a
un, sinon son représentant, sinon le client (avec son contact de facturation). Un syndic ou un payeur commun à
plusieurs clients n'a qu'une ligne, avec l'encours, la part échue et le retard le plus ancien. Par interlocuteur :
le détail des factures, **Copier le relevé** (texte à coller dans un message de relance ; le logiciel n'envoie pas de
mail aux clients) et l'**encaissement** de plusieurs factures d'un coup (tout ou rien, dans le périmètre, seulement
des factures encore à payer). L'interlocuteur est celui d'aujourd'hui, pas celui du jour de la facture : après un
changement de syndic, on relance le nouveau. Calcul : `src/lib/billing/encours.ts`.

## Numérotation (factures et avoirs)

Exigence légale (CGI, annexe II, art. 242 nonies A) : numéros uniques, chronologiques et continus, par société émettrice.

| Document | Format | Série |
| --- | --- | --- |
| Facture | `{CODE}-{AAMM}-{NNNN}` (ex. `ACME-2610-0001`) | par société et par mois |
| Avoir | `{CODE}-AV{AAAA}-{NNNN}` (ex. `ACME-AV2026-0001`) | par société et par année |

`{CODE}` est le code de la société émettrice (*Paramétrage → Sociétés*). Il est obligatoire pour émettre une facture.

Fonctionnement (`src/services/firestore-admin.ts`) :

- le numéro est attribué **dans la même transaction Firestore** que l'écriture de la facture ou de l'avoir.
  Si l'écriture échoue, le numéro n'est pas consommé : pas de trou possible ;
- un compteur par série dans la collection `counters` (`invoice_{préfixe}`, `creditNote_{préfixe}`) ;
- à l'ouverture d'une nouvelle série, le compteur repart du plus grand numéro déjà émis avec ce préfixe
  (reprise des factures émises avec l'ancien compteur global, sans doublon) ;
- un proforma ne consomme pas de numéro ; *Factures → Convertir en facture* lui en attribue un, daté du jour.

Société émettrice : celle du contrat, sinon celle du client, sinon la seule société configurée.
Elle est enregistrée sur la facture (`companyId`) et utilisée pour l'affichage et le PDF.

> Les avoirs émis avant ce changement gardent leur ancien numéro (`AV{AAAA}-{NNNN}`).
> Les factures émises avant ce changement par plusieurs sociétés partageaient un compteur mensuel unique :
> leurs séries peuvent présenter des sauts, sans doublon.

## Annulation : avoir, jamais de suppression

- Une facture émise ne peut pas être supprimée (règles Firestore, y compris pour un administrateur).
- Pour l'annuler : *Factures* → sélectionner une ou plusieurs factures → *Annuler par avoir*, ou bouton *Annuler par
  avoir* de la fiche facture. **Un avoir par facture**, qui l'annule entièrement ; motif choisi dans une liste
  (erreur de montant, de période, de client, double facturation, rejet de la plateforme, résiliation, geste
  commercial, autre) plus un commentaire, imprimés sur l'avoir. Aperçu PDF avant émission pour une facture seule.
- L'avoir et le passage de sa facture à « annulée » sont écrits dans la même transaction ; une facture déjà annulée ne
  peut pas recevoir un second avoir. En nombre, chaque facture est traitée à part : un refus (déjà annulée, hors
  périmètre) n'empêche pas les autres et figure au compte rendu, avec les contrats à refacturer.
- **Avoir interne** : une facture **rejetée par la plateforme** (statut RFE « Rejetée ») n'a pas été reçue par le
  client. Son avoir est interne : titre « AVOIR INTERNE », mention sur le PDF, statut de transmission « non concernée »
  (jamais transmis), colonne *Nature* de la liste des avoirs. Même série de numérotation que les autres avoirs. Les
  autres avoirs suivent le canal du client (plateforme, Chorus Pro, ou envoi au client). À confirmer avec la plateforme
  agréée et l'expert-comptable (traitement en e-reporting de l'avoir interne). Règles : `src/lib/billing/avoirs.ts`.
- Pas d'avoir partiel depuis cet écran (les avoirs de régularisation P1 restent à part).
- La période d'une facture annulée peut être refacturée.
- Seuls les proformas peuvent être supprimés.
- Depuis le navigateur, seul le statut d'encaissement d'une facture peut être modifié (due ↔ en retard ↔ payée).

## Archivage des PDF (copie conforme)

Chaque facture émise et chaque avoir sont rendus en PDF **une seule fois, à l'émission**
(`src/services/document-archive.ts`, modèle `src/lib/pdf/accounting-document.tsx`), puis stockés dans Cloud Storage :

```
archives/{société}/invoices/{année}/{numéro}.pdf
archives/{société}/credit-notes/{année}/{numéro}.pdf
```

- **Jamais réécrit** : l'écriture est conditionnelle (le fichier ne doit pas exister).
- **Empreinte SHA-256** enregistrée sur la facture / l'avoir (`pdf.sha256`, avec `pdf.path`, `pdf.size`, `pdf.generatedAt`)
  et **vérifiée à chaque téléchargement** : un fichier modifié après émission est refusé avec une erreur explicite.
- **Accès** : uniquement via `/api/documents/invoices/{id}` ou `/api/documents/credit-notes/{id}`, après contrôle de la session.
  Pas de lien public permanent. Les règles Storage interdisent tout accès au dossier `archives/` depuis le navigateur.
- **Proformas** : PDF généré à la demande, jamais archivé (sans valeur comptable).
- **Rattrapage** : si l'archivage échoue à l'émission, ou pour les factures émises avant cette fonctionnalité,
  le PDF est archivé au premier téléchargement.

> Les factures émises avant cette fonctionnalité sont archivées à leur premier téléchargement, avec les informations
> société / client **du moment du téléchargement**. Pour figer tout l'historique dès maintenant, ouvrez leur PDF une fois
> (un script d'archivage en masse peut être ajouté si besoin).

Mentions portées par le PDF : identité, SIRET et TVA intracommunautaire de la société émettrice ; nom, adresse et SIRET du client ;
numéro ; date d'émission ; échéance ; période ; désignation, quantité, prix unitaire HT ; total HT, taux et montant de TVA, total TTC ;
pénalités de retard, indemnité forfaitaire de recouvrement de 40 €, absence d'escompte ; pour un avoir, factures d'origine et motif.
**À faire valider par votre expert-comptable**, notamment le taux des pénalités de retard (repris de l'ancien modèle : 1,5 % par mois)
et, le cas échéant, la mention « option pour le paiement de la TVA d'après les débits ».

## Budget des contrats (fiche contrat › onglet Budget)

Un budget par contrat, **année civile** et **activité** : chiffre d'affaires et dépenses par nature (énergie, achats,
main-d'œuvre, sous-traitance), d'où une marge.

- **Saisie** (modules Contrats ou Facturation) ; « Reprendre le CA de l'échéancier » propose le chiffre d'affaires de
  l'année d'après les prestations (dernier coefficient de révision facturé ; P1 variable estimé sur son montant
  annuel). **Gel** du budget initial par un administrateur, une fois ; ensuite on révise, et l'initial reste affiché.
- **Réalisé** : factures moins avoirs, au prorata de la période facturée comprise dans l'année (une facture annulée et
  son avoir s'écartent ensemble) ; commandes engagées affectées au contrat, à leur date (sous-traitance à part, le
  reste en achats) ; heures validées à leur coût ; factures d'énergie des sites (saisies et flux des fournisseurs),
  au prorata de leur période, sur l'activité P1 (chauffage d'abord). Une ligne garde son activité même absente de la
  liste du contrat (P1A, €€, travaux P5 / P6 facturés sur le contrat) ; « non affecté » : sans code d'activité.
- **Atterrissage** : chiffre d'affaires réalisé + reste à facturer de l'année (échéancier ; P1 au compteur, au DJU ou
  en acompte sans montant annuel : le facturé de la même période l'an dernier, ce qui suit la saison de chauffe) ; pour chaque nature de
  dépense, le plus grand du budget révisé et du réalisé. Écart de marge = atterrissage − budget révisé.
- **Alertes** : nature dépassée, dépenses sans budget, chiffre d'affaires attendu sous le budget de plus de 5 %, marge
  en dérive (plus de 5 % du CA budgété) ou négative.

**Fiche client › onglet Budget** : somme des contrats du client, par contrat ou par activité (le réalisé compte aussi
pour les contrats sans budget). **Pilotage › Budgets** : les contrats budgétés de l'année dans le périmètre, regroupés
par contrat, client, agence ou activité, la plus forte dérive de marge en tête ; filtres agence et recherche,
« seulement les dérives », export CSV ; liste des contrats actifs sans budget.

Collection `budgets` (serveur seulement), un document par contrat et année. Calcul : `src/lib/budgets/budget.ts`,
`src/services/budgets-admin.ts`.

## Pilotage

### Pilotage ADV (Facturation › Suivi, onglet « Pilotage »)

Poste de travail du service facturation (`src/lib/pilotage/tcd.ts`, `src/components/pilotage/pilotage-adv.tsx`) :

- **Synthèse** : clients à facturer, **factures à sortir** (contrats ayant au moins une échéance facturable : une
  facture de contrat regroupe tout ce qui est facturable à la date), dont bloquées ; montant et nombre d'échéances en
  retard (retard max), à facturer aujourd'hui, à venir dans l'horizon.
- **Tableau croisé** Client → Contrat → Prestation → Échéances : à chaque niveau, retard max, montant en retard,
  du jour, à venir, échéances bloquées (et nombre d'échéances au montant connu seulement à la facture). On déplie
  ligne par ligne ou tout un niveau (boutons Clients, Contrats, Prestations, Échéances). Les plus en retard d'abord.
- **Focus** : « En retard et du jour » (par défaut), « Bloquées » (seulement les échéances facturables bloquées, avec
  la raison sous la prestation), « Tout l'horizon ». Recherche par client, contrat, site ou prestation.
- **Commentaires de suivi** (colonne Suivi) sur un contrat ou une prestation : motif (en cours, attente client,
  attente de relevé / donnée, paramétrage à corriger, litige, résolu, note), texte, auteur et date. Historisés :
  collection `suiviCommentaires` écrite par le serveur, sans modification ni suppression (règles Firestore) ; le
  dernier motif s'affiche dans le tableau, l'historique complet dans le fil (celui du contrat reprend ceux de ses
  prestations). La prestation commentée doit appartenir au contrat.

- **Filtres** (en tête, choix multiples avec recherche ; tous cumulés) : société (émettrice du contrat, sinon du
  client), agence et secteur (du client), **responsable facturation** (du contrat, « Sans responsable » compris),
  activité et site (de la prestation), client. Les agences se restreignent aux sociétés choisies, les secteurs aux
  agences, les sites aux clients. Ils s'appliquent à la synthèse, au tableau croisé, aux contrats en erreur (sauf
  activité et site) et aux factures émises (`src/lib/pilotage/filtres.ts`).
- **Factures émises** sur une période (mois en cours ou précédent, année en cours ou précédente, 12 derniers mois) :
  nombre de factures (numérotées, hors proforma ; annulées comprises, leur avoir est compté à part), montant HT, avoirs
  HT, net HT. Avec un filtre d'activité ou de site, seules les lignes correspondantes comptent (activité par le code
  de la ligne, site par la ligne ou l'élément facturé).
- **Responsable facturation** : utilisateur ADV du contrat, choisi sur la fiche du contrat (Détails du contrat) ou par
  l'import des contrats (colonne « Responsable facturation », e-mail).

### Liste des échéances (Facturation › Suivi, onglet « Liste des échéances »)

Pour chaque contrat actif, les échéances non facturées jusqu'à l'horizon choisi (30, 60 ou 90 jours), calculées par
le même moteur que la facture (`src/lib/pilotage/suivi-facturation.ts`, service `pilotage-admin.ts`) :

- **Statut** : *en retard* (facturable depuis N jours), *aujourd'hui*, *à venir* (dans N jours). La date de
  facturation dépend du terme (à échoir : début de période ; échu : lendemain de la fin).
- **Montant** : exact pour une échéance facturable (lignes de la facture qui serait émise, révision comprise) ;
  estimé (~, tarif de base) pour une échéance à venir ; « à la facture » pour les acomptes P1 et l'ECS au relevé,
  connus seulement au moment de facturer.
- **Bloquée** : la facture ne peut pas être émise (TVA manquante, relevé ECS absent, indice de révision non publié…),
  avec la raison. Un contrat dont l'échéancier ne se calcule pas (périodicité manquante…) est listé à part.
- Filtres : toutes, en retard, à venir, bloquées ; recherche par contrat ou client. Les onglets « Impayés » et
  « Paiements attendus » restent inchangés.

### Alertes compteurs (Compteurs › Alertes)

Calculées à la demande sur tous les relevés (`src/lib/pilotage/alertes-compteurs.ts`) :

| Alerte | Gravité | Règle |
|---|---|---|
| Index en baisse | critique | relevé plus bas que le précédent, hors relevé « corrigé » et hors changement de compteur déclaré (12 derniers mois) |
| Relevé ECS manquant | critique | ECS facturée au relevé sans relevé du dernier mois échu (facture bloquée) |
| Dérive de consommation | attention | conso/jour du dernier intervalle × > 2 ou < 0,5 par rapport à la même période l'an passé (± 20 jours), sinon à la médiane des 6 derniers intervalles (3 au moins) ; intervalles de 7 jours minimum |
| Relevés contradictoires | attention | plusieurs index différents le même jour (12 derniers mois) ; l'alerte dit lequel est retenu |
| Sans relevé | attention | compteur en service sans relevé depuis 45 jours, ou jamais relevé |
| Relevé estimé | info | dernier relevé estimé depuis plus de 30 jours |
| Consommation nulle | info | compteur ECS à index inchangé depuis 60 jours |

Les seuils sont dans `SEUILS`. Un compteur hors service n'a ni alerte « sans relevé » ni « consommation nulle ».

## Arrondis

`src/lib/money.ts` : chaque ligne est arrondie au centime, le HT est la somme des lignes arrondies,
la TVA est calculée sur ce HT puis arrondie, le TTC est HT + TVA.

## Tests

- `npm test` : arrondis, moteur de facturation, P1, pilotage (`tests/pilotage.test.ts`) ; `npm run test:billing` comprend les commentaires de suivi (`tests/pilotage-flow.test.ts`).
- `npm run test:billing` : numérotation, conversion de proforma, avoirs, archivage des PDF (émulateurs Firestore et Storage, Java requis).
- `npm run test:rules` : règles Firestore.
