
import type { SireneCheck } from '@/lib/entreprises';
import type { SituationSnapshot } from '@/lib/projects/types';
import { z } from 'zod';
import type {
    WorkQuote as AdvWorkQuote,
    WorkQuoteVersion as AdvWorkQuoteVersion,
    WorkQuoteLine as AdvWorkQuoteLine,
    WorkAffair as AdvWorkAffair,
    WorkBudgetLine as AdvWorkBudgetLine,
    WorkLot as AdvWorkLot,
    WorkPoste as AdvWorkPoste,
    WorkSituation as AdvWorkSituation,
    WorkSituationLine as AdvWorkSituationLine,
    PurchaseOrder as AdvPurchaseOrder,
    PurchaseOrderLine as AdvPurchaseOrderLine,
    CatalogArticle as AdvCatalogArticle,
    CatalogOuvrage as AdvCatalogOuvrage,
    OuvrageComposant as AdvOuvrageComposant,
    WorkLineType as AdvWorkLineType
} from './works/types';

export type {
    AdvWorkQuote,
    AdvWorkQuoteVersion,
    AdvWorkQuoteLine,
    AdvWorkAffair,
    AdvWorkBudgetLine,
    AdvWorkLot,
    AdvWorkPoste,
    AdvWorkSituation,
    AdvWorkSituationLine,
    AdvPurchaseOrder,
    AdvPurchaseOrderLine,
    AdvCatalogArticle,
    AdvCatalogOuvrage,
    AdvOuvrageComposant,
    AdvWorkLineType
};

export const ContractDocumentSchema = z.object({
    name: z.string(),
    type: z.string(),
    url: z.string().url(),
});

export const RevisionBaseIndexSchema = z.object({
    code: z.string(),
    value: z.number(),
    description: z.string().optional(),
});

export const ActivityDetailSchema = z.object({
    activityId: z.string(),
    amount: z.number().optional(),
    termId: z.string().optional(),
    scheduleId: z.string().optional(),
    revisionFormula: z.string().optional(),
    revisionBaseIndices: z.array(RevisionBaseIndexSchema).optional(),
    // P1 specific fields
    weatherStation: z.string().optional(),
    contractualTemperature: z.number().optional(),
    contractualDJU: z.number().optional(),
    contractualNB: z.number().optional(),
    ecsSmallQ: z.number().optional(),
    ecsNB: z.number().optional(),
});
export type ActivityDetail = z.infer<typeof ActivityDetailSchema>;

// --- Facturation électronique (réforme RFE) ---

/** Régime de facturation électronique d'un client. */
export const EINVOICING_REGIMES = ['b2b', 'b2g', 'b2c', 'international', 'excluded'] as const;
export type EInvoicingRegime = typeof EINVOICING_REGIMES[number];
/** Réglage sur la fiche client : « auto » = déduit de la typologie et du type privé / public. */
export type EInvoicingRegimeSetting = 'auto' | EInvoicingRegime;

/** Canal de transmission : plateforme agréée, Chorus Pro, e-reporting (données de transaction), aucun. */
export type EInvoicingChannel = 'pa' | 'chorus' | 'ereporting' | 'none';
export type EInvoicingStatus = 'to_send' | 'sent' | 'rejected' | 'not_applicable';

/** État de transmission figé sur une facture / un avoir à l'émission (recalculable tant qu'il n'est pas transmis). */
export type EInvoicingState = {
    regime: EInvoicingRegime;
    channel: EInvoicingChannel;
    address?: string; // Adresse électronique de facturation utilisée
    addressSource?: 'contract' | 'client' | 'siren';
    status: EInvoicingStatus;
    blocking?: string[]; // Anomalies empêchant la transmission
    warnings?: string[];
    computedAt: string;
    statusAt?: string;
    statusBy?: string;
    platformReference?: string; // Identifiant attribué par la plateforme agréée / Chorus Pro
    comment?: string;
    chorus?: ChorusAddressing; // Adressage Chorus Pro figé à l'émission (canal « chorus »)
};

// --- Chorus Pro ---

/**
 * Cadre de facturation Chorus Pro (marchés de services et de fournitures) :
 *   A1  facture du titulaire ou d'un fournisseur ;
 *   A9  facture d'un sous-traitant en paiement direct : validée d'abord par le titulaire ;
 *   A12 facture d'un cotraitant : validée d'abord par le mandataire du groupement.
 * Les cadres des marchés de travaux (A4, A10, A13…) ne sont pas encore gérés.
 */
export const CHORUS_FRAMEWORKS = ['A1', 'A9', 'A12'] as const;
export type ChorusFramework = typeof CHORUS_FRAMEWORKS[number];

/** Engagement juridique (bon de commande) émis par l'acheteur, valable sur une période. */
export type ChorusLegalCommitment = {
    number: string;
    startDate: string;  // YYYY-MM-DD
    endDate?: string;   // YYYY-MM-DD, incluse ; vide = sans fin
    comment?: string;
    /** Numéro de commande du client (distinct de l'engagement juridique). */
    orderNumber?: string;
    /** Imputation budgétaire (IB, « fonction ») du client. */
    budgetLine?: string;
    /** Sites couverts ; vide : tous les sites du contrat. Un engagement propre au site prime sur un engagement global. */
    siteIds?: string[];
    /** Bon de commande (PDF) : joint à chaque facture datée dans la période de l'engagement. */
    piece?: import('@/lib/billing/pieces-jointes').PieceJointe;
};

/** Paramètres Chorus Pro propres à un contrat (prioritaires sur ceux du client). */
export type ContractChorusSettings = {
    framework?: ChorusFramework;     // absent = A1
    validatorSiret?: string;         // A9 : titulaire ; A12 : mandataire
    validatorServiceCode?: string;
    serviceCode?: string;            // code service du destinataire pour ce contrat
    marketNumber?: string;
    legalCommitments?: ChorusLegalCommitment[];
};

/** Adressage Chorus Pro d'une facture : ce qui sera déposé. */
export type ChorusAddressing = {
    framework: ChorusFramework;
    recipientSiret?: string;
    serviceCode?: string;
    serviceCodeSource?: 'contract' | 'client';
    legalCommitment?: string;
    legalCommitmentSource?: 'order' | 'contract' | 'client';
    marketNumber?: string;
    validatorSiret?: string;
    validatorServiceCode?: string;
};

/** Nombre facultatif saisi dans un champ : vide = null (Firestore refuse « undefined »). */
const optionalPositiveNumber = z.preprocess(
    v => (v === '' || v === null || v === undefined || (typeof v === 'number' && Number.isNaN(v)) ? null : Number(v)),
    z.number({ invalid_type_error: 'Nombre attendu.' }).positive('Doit être positif.').nullable(),
).optional();

export const ClientBaseSchema = z.object({
    name: z.string().min(2, "La raison sociale est requise."),
    address: z.string().min(1, "L'adresse est requise."),
    postalCode: z.string().min(1, "Le code postal est requis."),
    city: z.string().min(1, "La ville est requise."),
    clientType: z.enum(["private", "public"], { required_error: "Le type de client est requis." }),
    typologyId: z.string({ required_error: "La typologie est requise." }),
    // Hierarchy fields
    companyId: z.string({ required_error: "La société est requise." }).min(1, "La société est requise."),
    agencyId: z.string({ required_error: "L'agence est requise." }).min(1, "L'agence est requise."),
    sectorId: z.string({ required_error: "Le secteur est requis." }).min(1, "Le secteur est requis."),
    representedBy: z.string().optional(),
    payer: z.string().optional(), // Payeur distinct du facturé (ex. l'État pour un ministère) ; nom d'un tiers
    externalCode: z.string().optional(),
    externalRef: z.string().optional(), // Réf. externe (ancienne codification) ; externalCode porte le code client CLI
    paymentTermId: z.string().optional(), // Conditions de paiement (vide : 30 jours)
    isBe: z.boolean().default(false),
    beName: z.string().optional(),
    beEmail: z.string().email({ message: "Email BE invalide." }).optional().or(z.literal('')),
    bePhone: z.string().optional(),
    useChorus: z.boolean().default(false),
    siret: z.string().optional(),
    vatNumber: z.string().trim().optional()
        .refine(v => !v || /^[A-Z]{2}[A-Z0-9]{2,13}$/.test(v.replace(/\s/g, '')), "Format attendu : code pays puis numéro (ex. FR12345678901)."),
    chorusServiceCode: z.string().optional(),
    chorusLegalCommitmentNumber: z.string().optional(),
    chorusMarketNumber: z.string().optional(),
    // Exigences de la structure destinataire dans l'annuaire Chorus Pro
    chorusServiceCodeRequired: z.boolean().optional(),
    chorusLegalCommitmentRequired: z.boolean().optional(),
    // Relation commerciale : un prospect devient client à l'acceptation d'un devis (absent = client)
    relation: z.enum(['prospect', 'client']).optional(),
    // Devis : conditions propres au client (vides = celles de la société)
    quoteCoefficient: optionalPositiveNumber,
    quoteLaborRate: optionalPositiveNumber,
    // Facturation électronique
    einvoicingRegime: z.enum(['auto', ...EINVOICING_REGIMES]).optional(), // absent = « auto »
    einvoicingAddress: z.string().trim().optional()
        .refine(v => !v || /^\d{9}(_[A-Za-z0-9.-]+){0,2}$/.test(v), "Format attendu : SIREN (9 chiffres), éventuellement suivi de _SIRET et/ou _code de routage."),
});

export const ClientSchema = ClientBaseSchema.superRefine((data, ctx) => {
    if (data.useChorus && (!data.siret || data.siret.length === 0)) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "Le SIRET est obligatoire si le dépôt Chorus est activé.",
            path: ["siret"],
        });
    }
    if (data.clientType === 'public' && (!data.siret || data.siret.length === 0)) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "Le SIRET est obligatoire pour un client public.",
            path: ["siret"],
        });
    }
});


export type Client = z.infer<typeof ClientSchema> & {
    /** Analytique : code généré par Zenergya, figé (lib/analytique) ; absent tant qu'il n'est pas figé. */
    analyticCode?: string | null;
    /** Analytique : code externe (outil comptable), prioritaire sur le code généré. */
    analyticExternal?: string | null;
    id: string;
    sireneCheck?: SireneCheck; // Dernier contrôle du SIRET dans le répertoire des entreprises (API de l'État)
    typologyName?: string; // denormalized for display
    clientNumber?: string; // N° Chrono
    paymentTermId?: string; // Conditions de paiement (sinon 30 jours)
    externalRef?: string; // Réf. externe : code du client dans un autre système (ancienne codification)
    createdAt?: string; // Timestamp
    createdBy?: string; // User ID/Name
};

// --- Contact Type ---
export type Contact = {
    id: string;
    clientId: string;
    type: 'technique' | 'facturation' | 'principal' | 'autre';
    name: string;
    email?: string;
    phone?: string;
    role?: string; // Descriptif libre du rôle (ex: "Gardien", "Directeur technique")
};


export type Site = {
    id: string;
    contractId: string; // Link to Contract
    clientId?: string; // Optional, can be derived or kept for easier querying
    clientName?: string; // Denormalized for display
    name: string;
    code?: string; // Code Zenergya (SIT-00001) : attribué à la création, immuable. Identifiant maître du site.
    siteNumber?: string; // Numéro libre du site (client, ancien système…), distinct du code
    externalRef?: string; // Réf. externe : code du site dans un autre système (ancienne codification)
    address: string;
    postalCode?: string;
    city?: string;
    activityIds?: string[];
    amounts?: { activityId: string; amount: number }[]; // Montants annuels HT facturés par activité
    /** 'services' : montants calculés à partir des prestations en vigueur (non saisis) ; absent : saisis à la main. */
    amountsSource?: 'services';
    amountsComputedAt?: string;

    // --- Billing & Revision (moved from Contract) ---
    billingSchedule?: string; // Périodicité de facturation
    termId?: string; // Terme/Échéance
    monthlyBilling?: MonthlyBilling[]; // Échéancier mensuel

    // Revisions per site
    revisionP1?: RevisionInfo;
    revisionP2?: RevisionInfo;
    revisionP3?: RevisionInfo;
    analyticP1?: string;
    analyticP2?: string;
    analyticP3?: string;

    // --- P1 Specific (moved from Contract) ---
    hasHeating?: boolean;
    hasECS?: boolean;
    hasInterest?: boolean;
    heatingReferenceDju?: number; // DJU de référence annuel
    heatingWeatherStation?: string; // Station météo
    contractualNB?: number; // NB (Nombre de Base)
    smallQ?: number; // Petit q (Quantité/Coeff)

    // --- Legacy conditional fields (moved from Contract) ---
    heatingDays?: number; // Jours de chauffe (MF)
    baseDJU?: number; // DJU de base (MT)
    weatherStationCode?: string; // Station météo (MT)
    consumptionBase?: number; // Base de consommation (Intéressement)
    shareRateClient?: number; // Taux partage client (Intéressement)
    shareRateOperator?: number; // Taux partage exploitant (Intéressement)
}

export type MeterType = {
    id: string;
    code: string;
    label: string;
    unit: string;
}

export type Meter = {
    id: string;
    code: string; // Code Zenergya (CPT-00001) : attribué à la création, immuable. Identifiant maître du compteur.
    name: string;
    reference?: string; // PDL / PCE
    externalRef?: string; // Réf. externe : code du compteur dans un autre système (ancienne codification)
    siteId: string;
    siteName?: string; // denormalized
    clientName?: string; // denormalized from site
    type: string; // e.g., 'Eau Chaude', 'Chauffage' - From MeterType label
    unit: string; // e.g., 'kWh', 'm3' - From MeterType unit
    location?: string;
    status: 'on' | 'off';
    lastModified: string; // ISO date string
    /** Dernier relevé du compteur (jour AAAA-MM-JJ, index, type) : tenu à jour par le serveur à chaque saisie, suppression ou import de relevé. */
    lastReadingDate?: string | null;
    lastReadingValue?: number | null;
    lastReadingType?: string | null;
    modifiedBy: string; // user name/id
}

export type MeterReading = {
    id: string;
    meterId: string;
    contractId?: string; // Optional, can be inferred from date/site
    date: string; // ISO String date
    value: number;
    type: 'REEL' | 'ESTIME' | 'CORRIGE' | 'AUTO';
    /** Changement de compteur ce jour-là : index de dépose de l'ancien et de pose du nouveau (lib/releves) ; `value` est l'index du nouveau. */
    changement?: import('@/lib/releves').ChangementCompteur;
    source: 'MANUEL' | 'IMPORT' | 'API';
    comment?: string;
    unit?: string; // Copied from meter for convenience
};


export type MonthlyBilling = {
    month: number;
    percentage: number;
    date?: number; // jour du mois
}

export type RevisionInfo = {
    ruleId?: string;          // Link to RevisionRule (calculation engine)
    formulaId?: string | null; // Link to RevisionFormula (contractual text)
    formula?: string;         // Custom formula string (fallback)
    periodicity?: 'annual' | 'semi-annual' | 'quarterly'; // Revision frequency
    anniversaryDate?: string; // Anniversary date for revision (MM-DD format)
    baseDate?: string;        // Reference/base date (YYYY-MM-DD)
    baseAmount?: number;      // Base amount to revise
    date?: string;            // Legacy: ISO String date
}

export type HeatingRevisionIndices = {
    molecule0?: number;
    ticgn0?: number;
    atrd2_0?: number;
    cee0?: number;
};

export type EcsRevisionIndices = {
    peg0?: number;
    ticgn0?: number;
    atrd3_0?: number;
    cee0?: number;
};

export type ContractDocument = z.infer<typeof ContractDocumentSchema>;

export type Contract = {
    /** Analytique : code généré par Zenergya, figé (lib/analytique) ; absent tant qu'il n'est pas figé. */
    analyticCode?: string | null;
    /** Analytique : code externe (outil comptable), prioritaire sur le code généré. */
    analyticExternal?: string | null;
    id: string;
    clientId: string;
    companyId?: string; // Société émettrice (sinon : celle du client)
    billingManagerId?: string | null; // Responsable facturation (utilisateur ADV) : portefeuille du pilotage
    einvoicingAddress?: string; // Adresse électronique de facturation propre au contrat (prioritaire sur celle du client)
    chorus?: ContractChorusSettings; // Chorus Pro : cadre de facturation, valideur, code service, engagements
    /** Annexes jointes aux factures (toutes, d'une période, ou la prochaine seulement) ; voir lib/billing/pieces-jointes. */
    annexesFacture?: import('@/lib/billing/pieces-jointes').AnnexeFacture[];
    /** Transmission des pièces jointes : séparées de la facture (défaut) ou fusionnées en un seul PDF. */
    modePiecesJointes?: import('@/lib/billing/pieces-jointes').ModePiecesJointes;
    /** Annexes générées à l'émission et jointes à la facture (fiche de révision des prix, récapitulatif par site). */
    annexesGenerees?: { revision?: boolean; recapSites?: boolean };
    clientName: string; // Denormalized for easy display
    siteIds: string[];
    startDate: string; // ISO String date
    endDate: string; // ISO String date
    activityIds: string[];
    status: "Actif" | "Résilié" | "Terminé" | "Brouillon";
    validationStatus: "pending_validation" | "validated" | "refused";
    /** Modifications faites sur le contrat validé (champs contractuels par la contrathèque, statut changé à la main) : trace écrite par le serveur. */
    modificationsValidees?: { par: string; le: string; champs?: Record<string, { libelle: string; avant: string | number | boolean | null; apres: string | number | boolean | null }>; statut?: { avant: string; apres: string } }[];
    marketId?: string;
    terminationDate?: string; // ISO String for cancellation date
    documents?: ContractDocument[]; // Champ pour la GED
    /** Analytique : codes externes des prestations (activités) du contrat, par activité (ex. eOTP SAP). */
    analyticActivites?: Record<string, string>;
    /** Analytique : un code par site sous chaque prestation, sur les lignes de facture (option). */
    analyticSite?: boolean;
    /** Révision des prix par activité : héritée par les prestations de l'activité qui n'ont pas leur propre règle. */
    revisions?: ContractRevision[];
    /** Contrathèque : documents annexes ajoutés par un administrateur (en plus des pièces du contrat et de ses documents). */
    annexes?: AnnexeContrat[];

    // Identification
    contractNumber?: string; // N° Contrat (CTR-ANNÉE-N° Client-001)
    createdAt?: string; // Timestamp
    createdBy?: string; // User ID/Name
    requesterEmail?: string; // Email of the user who created the contract
    refusalReason?: string; // Reason for refusal by admin
    label?: string; // Libellé (= Localité / Spécificité)
    name?: string; // Nom Contrat (= Nom Client + '-' + Libellé Contrat)
    externalRef?: string; // Réf. externe : n° du contrat dans un autre système (ancienne codification)
    validatedAt?: string;
    validatedBy?: string;
    paymentTermId?: string; // Conditions de paiement propres au contrat (prioritaires sur celles du client)

    // Global amounts
    baseAmountP1?: number; // Montant global base marché P1 HT/AN
    baseAmountP2?: number; // Montant global base marché P2 HT/AN
    baseAmountP3?: number; // Montant global base marché P3 HT/AN
    baseAmountP3R?: number; // Montant global base marché P3R HT/AN
    signedByCompany?: boolean;
    signedByClient?: boolean;

    // Contract conditions
    /** Présentation : une facture détaillée par site, une facture globale, ou une facture par site (« une facture par cité »). */
    invoicingType: 'multi-site' | 'global' | 'par-site';
    renewal: boolean;
    renewalDuration?: string;
    tacitRenewal: boolean;
    noticePeriod?: string;

    activitiesDetails?: ActivityDetail[];

    marketType?: 'Marché Public' | 'Marché Privé';
    shareRate?: number[];
    revisionFormula?: string;
    p1SubTypes?: string[]; // P1 sub-types: chauffage, ecs, refac, abonnement

    // --- Legacy fields kept for single-site inheritance ---
    // When a contract has a single site, these can be inherited by the site
    billingSchedule?: string; // Legacy: moved to Site
    term?: string; // Legacy: moved to Site
    monthlyBilling?: MonthlyBilling[]; // Legacy: moved to Site
    revisionP1?: RevisionInfo; // Legacy: moved to Site
    revisionP2?: RevisionInfo; // Legacy: moved to Site
    revisionP3?: RevisionInfo; // Legacy: moved to Site
};

// --- New Contract Event Types ---

/** Validation d'un document de contrat (avenant, OS, reconduction, résiliation, changement de syndic ou de BE). Absente : document antérieur à la validation (considéré validé). */
export type ValidationDocument = {
    validationStatus?: 'pending_validation' | 'validated' | 'refused';
    refusalReason?: string;
    validatedAt?: string;
    validatedBy?: string;
    /** Nom du fichier de la pièce justificative (documentUrl). */
    documentName?: string;
    /** Valeurs corrigées par la contrathèque à la validation (ancienne et nouvelle valeur affichées). */
    corrections?: { champ: string; libelle: string; avant: string; apres: string; par: string; le: string }[];
    /** Champs contrôlés contre le document à la validation. */
    controledFields?: string[];
};

export type Amendment = ValidationDocument & {
    /** Avenant ou ordre de service (même saisie). Absent : avenant. */
    nature?: 'avenant' | 'os';
    id: string;
    contractId: string;
    contractNumber?: string; // Denormalized
    createdAt: string;
    createdBy: string;
    impactsDuration: boolean;
    newEndDate?: string;
    impactsServices: boolean;
    impactedServices?: string[]; // Activity IDs
    impactP1?: number; // +/- value
    impactP2?: number; // +/- value
    impactP3?: number; // +/- value
    impactP3R?: number; // +/- value
    effectiveDate: string;
    description: string;
    signed: boolean;
    documentUrl?: string; // Avenant PDF
    dpgfUrl?: string; // DPGF
};

export type Termination = ValidationDocument & {
    id: string;
    contractId: string;
    contractNumber?: string; // Denormalized
    createdAt: string;
    createdBy: string;
    effectiveDate: string;
    reason: string;
    documentUrl?: string;
};

export type Renewal = ValidationDocument & {
    id: string;
    contractId: string;
    contractNumber?: string; // Denormalized
    createdAt: string;
    createdBy: string;
    newEndDate: string;
    duration: string;
    documentUrl?: string;
};

export type TrusteeChange = ValidationDocument & {
    id: string;
    contractId: string;
    contractNumber?: string; // Denormalized
    createdAt: string;
    createdBy: string;
    currentRepresentative?: string;
    newRepresentative: string;
    /** Adresse du nouveau syndic : celle où partiront les factures (reportée dans l'annuaire des tiers à la validation). */
    newAddress?: string;
    newPostalCode?: string;
    newCity?: string;
    contactEmail?: string;
    effectiveDate: string;
    documentUrl?: string;
};

export type BeChange = ValidationDocument & {
    id: string;
    contractId: string;
    contractNumber?: string; // Denormalized
    createdAt: string;
    createdBy: string;
    currentBe?: string;
    newBe: string;
    contactEmail?: string;
    effectiveDate: string;
    documentUrl?: string;
};

export type Interest = {
    id: string;
    serviceId: string; // P1 Heating Service
    meterId?: string; // Main Heating Meter
    seasonLabel: string; // e.g., '2024-2025'

    // Period
    startDate: string; // date_allumage
    endDate: string; // date_arret

    // Readings (Snapshots)
    startReadingId?: string;
    endReadingId?: string;
    startIndex: number;
    endIndex: number;

    // Reference Data (Snapshot from Service)
    referenceDju: number;
    referenceNb: number; // MWh
    conversionCoefficient: number; // Snapshot from meter/service

    // Calculated Results
    ncMwh: number; // (Index Fin - Index Début) * Coeff
    measuredDju: number; // Sum of daily DJU
    correctedNb: number; // NB * (DJU Mesure / DJU Ref)
    deviationPercentage: number; // (NC - NB Corr) / NB Corr
    sharingPercentage?: number; // Snapshot of % partagé
    sharingQuantity: number; // MWh subject to sharing
    unitPrice: number; // Snapshot
    interestAmount: number;
    gainLoss: number; // Numeric value of gain/loss

    calculationDate: string;
    comment?: string;
};

// --- Settlement System Types ---

export type SettlementTargetType = 'P1' | 'P2' | 'P3' | null;
export type SettlementMethodType = 'PRORATA_JOURS' | 'PRORATA_MOIS' | 'FORFAIT_FIXE' | 'CONSO_REELLE' | 'ECHEANCIER';

export type SettlementRule = {
    id: string;
    code: SettlementMethodType;
    label: string;
    description?: string;
    targetType: SettlementTargetType;
    isActive: boolean;
};

export type SettlementReason = 'RESILIATION' | 'FIN_ANNEE' | 'AVENANT' | 'CHANGEMENT_SYNDIC' | 'AUTRE';

export type ServiceSettlement = {
    id: string;
    serviceId: string;
    ruleId: string; // FK to SettlementRule

    startDate: string; // Period start
    endDate: string; // Period end
    reason: SettlementReason;

    // Snapshots
    ruleSnapshot?: SettlementRule; // Snapshot of the rule used

    // P1 Details (Real Consumption)
    p1Detail?: {
        meterId?: string;
        startReadingId?: string;
        endReadingId?: string;
        startIndex: number;
        endIndex: number;
        consumption: number;
        conversionCoefficient: number;
    };

    // P2/P3 Details (Prorata/Flat Fee)
    fixedDetail?: {
        annualAmountReference: number; // Montant de base (Snapshot)
        prorataMode: 'JOURS' | 'MOIS' | 'ECHEANCES';
        daysInPeriod?: number; // Nb jours dans la période de décompte (numérateur)
        daysInBase?: number; // Nb jours dans l'année de référence (dénominateur)
        monthsInPeriod?: number;
        totalInstallments?: number; // Nb échéances total
        billedInstallments?: number; // Nb échéances déjà facturées
    };

    // Financial Results
    amountHt: number;
    vatRate: number; // Snapshot from service
    amountTtc: number;

    calculationDate: string;
    comment?: string;
};

export type Dju = {
    id: string;
    stationCode: string;
    stationName: string;
    date: string; // YYYY-MM-DD
    value: number;
};

export type WeatherStation = {
    id: string;
    code: string;                   // Identifiant unique, ex: "NICE", "PARIS-MONTSOURIS"
    name: string;                   // Nom affiché, ex: "Nice Côte d'Azur"
    department?: string;            // Ex: "06"
    region?: string;
    referenceDjuAnnual?: number;    // DJU trentenaire (référence 30 ans)
    isActive: boolean;
};

export type DjuMonthly = {
    id: string;
    stationCode: string;
    period: string;                 // YYYY-MM
    value: number;                  // Somme des DJU journaliers du mois
    source: 'IMPORT' | 'COMPUTED' | 'MANUAL';
};

export type InvoiceStatus = "paid" | "due" | "overdue" | "proforma" | "cancelled";

export type InvoiceLineItem = {
    description: string;
    quantity: number;
    unitPrice: number;
    total: number;
    siteId?: string; // Optional: for detailed billing per site
    siteName?: string; // Nom du site à l'émission (facture détaillée par site)
    activityCode: string; // To group items by P1, P2, etc.
    vatRate?: number; // Taux de TVA de la ligne, en % (factures multi-taux, ex. issues d'un devis)
    unit?: string;
    // Échéancier des contrats : élément facturé (prestation ou montant de site) et période de la ligne.
    itemKey?: string;        // « svc:<id> » ou « site:<site>:<activité> »
    itemKeys?: string[];     // facturation globale : éléments regroupés sur la ligne
    serviceId?: string;
    periodStartDate?: string; // AAAA-MM-JJ
    periodEndDate?: string;   // AAAA-MM-JJ
    baseAmount?: number;      // Montant avant révision
    /** Acompte P1 : détail par mois (quantité estimée, prix révisé, montant) ; sert à la régularisation. */
    p1Acompte?: { siteId: string; usage?: 'chauffage' | 'ecs'; mois: { mois: string; quantite: number; prix: number; montant: number }[] };
    /** ECS au relevé : relevés utilisés par compteur (index de début et de fin), volume, prix au m³ et montant. */
    /**
     * P1 au compteur (chauffage, ECS) : quantité et montant de l'échéance, compteurs et index pris (relevés figés),
     * et détail par mois (annexe). `volume` : quantité totale (m³ ou MWh) ; `prix` : prix moyen appliqué.
     */
    p1Releve?: {
        siteId: string; mois: string; volume: number; prix: number; montant: number;
        compteurs: { meterId: string; code: string; debut: { readingId: string; date: string; index: number }; fin: { readingId: string; date: string; index: number; type?: string }; volume: number; /** Répartition par mois calendaire : tous les relevés qui ont servi au calcul (figés). */ calendaire?: boolean; releves?: string[] }[];
        usage?: 'chauffage' | 'ecs'; unite?: 'MWh' | 'm³';
        detail?: import('@/lib/billing/p1-compteur').MoisFacture[];
    };
    /** MTI au DJU : P1 annuel de base, DJU contractuels, et par mois la partie chauffée, ses DJU, C/C0 et le montant. */
    p1Dju?: {
        siteId: string; base: number; djuReference: number; montant: number;
        mois: { mois: string; debut: string; fin: string; dju: number; coefficient: number; revise: number; montant: number; indices?: import('@/lib/billing/p1-compteur').PrixDuMois['indices'] }[];
    };
    /** Analytique figée à l'émission : code effectif, codes généré et externe, axes (lib/analytique). */
    analytique?: import('@/lib/analytique').AnalytiqueLigne;
    /** Régularisation P1 : site et mois régularisés (réel − acomptes, décompte MTI, ou prix annuel de l'exercice), ou intéressement facturé. */
    p1Regul?: { siteId: string; usage?: 'chauffage' | 'ecs' | 'total'; mois: string[]; reel: number; acomptes: number; decompte?: import('@/lib/billing/p1-decompte').DecompteSaison[]; prixAnnuel?: import('@/lib/billing/p1-prix-annuel').PrixAnnuel[] } | { siteId: string; interestId: string };
    revision?: { date: string; coefficient: number; rule: string; indices: { code: string; periods: string[]; value: number; base: number; basePeriod: string }[] };
    /** Refacturation à l'euro l'euro (€€) : facture du fournisseur refacturée, son montant et les frais de gestion (%). */
    refacturation?: { factureId: string; siteId: string; fournisseur: string; numero: string; date: string; debut?: string; fin?: string; montantFournisseur: number; frais: number };
};

/** Ventilation de la TVA par taux (rate en %). Absente : TVA unique (`taxRate`). */
export type VatBreakdown = { rate: number; base: number; amount: number }[];

/** Facture issue d'un devis accepté. */
export type InvoiceQuoteLink = {
    id: string;
    number: string;
    version: number;
    billingKind: 'acompte' | 'solde' | 'totale';
    percent?: number;                 // acompte : % du devis
    acceptedAt?: string;
    purchaseOrderNumber?: string;
    /** Solde : acomptes déduits. */
    deposits?: { invoiceId: string; invoiceNumber: string; date: string; subtotal: number; tax: number }[];
};

export type Invoice = {
    id: string;
    invoiceNumber?: string; // Chronological invoice number, optional for proforma
    proformaNumber?: string; // Référence du proforma (PRO-AAAAMM-XXXXXX), hors numérotation des factures
    contractId: string;
    /** Contrat « une facture par site » : le site facturé. */
    siteId?: string;
    siteName?: string;
    clientId: string;
    clientName: string; // Denormalized
    date: string; // ISO String date
    dueDate: string; // ISO String date
    status: InvoiceStatus;
    lineItems: InvoiceLineItem[];
    /** Listes : le détail des lignes n'est pas transmis ; `annexeP1` indique si le document a une annexe P1. */
    annexeP1?: boolean;
    subtotal: number;
    tax: number;
    total: number;
    periodStartDate?: string; // ISO String date
    periodEndDate?: string; // ISO String date
    companyId?: string; // Société émettrice (absente sur les factures antérieures)
    issuedAt?: string; // Horodatage d'attribution du numéro
    cancelledByCreditNoteId?: string; // Avoir ayant annulé la facture
    taxRate?: number; // Taux de TVA appliqué (ex. 0.1)
    vatBreakdown?: VatBreakdown; // TVA par taux (factures multi-taux)
    quoteId?: string; // Devis d'origine (requêtes)
    quote?: InvoiceQuoteLink;
    projectId?: string; // Affaire P6 (requêtes)
    situation?: SituationSnapshot; // Facture de situation : état cumulé après cette situation
    pdf?: ArchivedPdf; // PDF archivé à l'émission (copie conforme)
    einvoicing?: EInvoicingState; // Facturation électronique (RFE)
    /** Pièces jointes figées à l'émission (bon de commande, annexes), copiées à côté du PDF archivé. */
    piecesJointes?: import('@/lib/billing/pieces-jointes').PieceFigee[];
    /** Mode « fusionné » : facture et pièces en un seul PDF, archivé. */
    pdfFusionne?: ArchivedPdf;
    /** Export comptable : lot qui a envoyé la pièce en comptabilité (absent : jamais exportée, ou lot annulé). */
    comptabilite?: ExportComptablePiece;
    /** Exports annulés par un administrateur (la pièce a pu repartir dans un autre lot). */
    comptabiliteAnnulations?: { lotNumero?: string; exporteLe?: string; annuleLe: string; annulePar: string; motif: string }[];
};

/** Marquage d'une pièce exportée en comptabilité. */
export type ExportComptablePiece = { lotId: string; lotNumero: string; exporteLe: string; par: string };

/** PDF d'une facture ou d'un avoir, archivé une seule fois dans Cloud Storage puis jamais réécrit. */
export type ArchivedPdf = {
    path: string; // Chemin dans le bucket (archives/…)
    sha256: string; // Empreinte du fichier : preuve d'intégrité
    size: number; // Octets
    generatedAt: string; // ISO
};

export type CreditNote = {
    id: string;
    creditNoteNumber: string;
    /** Motif typé (lib/billing/avoirs) ; le texte imprimé est dans `reason`. Absent : avoir antérieur ou de régularisation. */
    motif?: string;
    /** Interne : annule une facture rejetée par la plateforme, jamais transmis. */
    nature?: 'interne' | 'standard';
    originalInvoiceIds: string[];
    /** Numéros des factures annulées (ajoutés par le serveur à la lecture des avoirs d'une période). */
    originalInvoiceNumbers?: string[];
    contractId: string;
    clientId: string;
    clientName: string;
    date: string; // ISO date
    status: 'finalized';
    lineItems: InvoiceLineItem[];
    /** Listes : le détail des lignes n'est pas transmis ; `annexeP1` indique si le document a une annexe P1. */
    annexeP1?: boolean;
    subtotal: number;
    tax: number;
    total: number;
    reason: string;
    vatBreakdown?: VatBreakdown; // TVA par taux (avoir d'une facture multi-taux)
    companyId?: string; // Société émettrice (absente sur les avoirs antérieurs)
    pdf?: ArchivedPdf; // PDF archivé à l'émission (copie conforme)
    einvoicing?: EInvoicingState; // Facturation électronique (RFE)
    /** Export comptable : lot qui a envoyé la pièce en comptabilité (absent : jamais exportée, ou lot annulé). */
    comptabilite?: ExportComptablePiece;
    /** Exports annulés par un administrateur (la pièce a pu repartir dans un autre lot). */
    comptabiliteAnnulations?: { lotNumero?: string; exporteLe?: string; annuleLe: string; annulePar: string; motif: string }[];
}

// --- Travaux (Works) Types (Legacy) ---
export type WorkProject = {
    id: string;
    name: string;
    clientId: string;
    clientName: string;
    siteId: string;
    siteName: string;
    status: "En cours" | "Terminé" | "Brouillon";
    startDate: string;
    totalHT: number;
};

export type WorkQuote = {
    id: string;
    projectId: string;
    number: string;
    date: string;
    totalHT: number;
    status: "Brouillon" | "Envoyé" | "Accepté" | "Refusé";
};

export type ProgressSituation = {
    id: string;
    projectId: string;
    number: number;
    date: string;
    percentage: number;
    amount: number;
    status: "Brouillon" | "Validée" | "Facturée";
};


// Settings Types
export type Company = {
    id: string;
    code: string;
    name: string;
    logoUrl?: string;
    address?: string;
    postalCode?: string;
    city?: string;
    siret?: string;
    siren?: string;
    vatNumber?: string;
    // Mentions légales des factures (lib/billing/mentions)
    legalForm?: string;                   // forme juridique (SAS, SA…)
    shareCapital?: number | null;         // capital social en €
    rcsCity?: string;                     // ville d'immatriculation au RCS
    vatOnDebits?: boolean;                // option pour le paiement de la TVA d'après les débits
    latePenaltyRate?: string;             // taux des pénalités de retard (vide : 1,5 % par mois)
    earlyPaymentDiscount?: string;        // conditions d'escompte (vide : pas d'escompte)
    /** Date d'entrée en vigueur de l'obligation d'émission électronique pour cette société (ISO, ex. 2027-09-01). */
    einvoicingStartDate?: string;
    // Devis : valeurs par défaut (la fiche client peut fixer son coefficient et son taux horaire)
    /** Commandes d'achat : seuils de validation en € HT (lib/commandes) ; absents : seuils par défaut. */
    purchaseThresholds?: import('@/lib/commandes').SeuilsValidation;
    quoteCoefficient?: number | null;     // coefficient de vente sur le déboursé
    quoteLaborRate?: number | null;       // taux horaire de main-d'œuvre facturé (€ HT / h)
    quoteLaborCost?: number | null;       // coût horaire interne de la main-d'œuvre (€ / h)
    quoteValidityDays?: number | null;    // durée de validité d'un devis (jours)
    quoteDefaultVatRate?: number | null;  // TVA proposée pour une nouvelle ligne (%)
    // Assurance professionnelle (décennale pour les travaux) : mentionnée sur les devis
    insurer?: string;                     // assureur et coordonnées
    insurancePolicy?: string;             // n° de contrat
    insuranceCoverage?: string;           // couverture géographique
    quoteFooterText?: string;             // mentions complémentaires en pied de devis
}

export type Agency = {
    id: string;
    name: string;
    /** Code court (2 à 8 caractères) : segment du code analytique. */
    code?: string;
    companyId: string;
    companyName?: string; // Optional for display
}

export type Sector = {
    id: string;
    name: string;
    /** Code court (2 à 8 caractères) : segment du code analytique. */
    code?: string;
    agencyId: string;
    agencyName?: string; // Optional for display
}

export type Activity = {
    id: string;
    code: string;
    label: string;
    type: 'P1' | 'P2' | 'P3';
    /** Nature de l'opération sur les factures ; absente : biens pour le P1 (fourniture d'énergie), services sinon. */
    operationNature?: 'biens' | 'services';
    vatRateId?: string; // TVA par défaut de l'activité (sinon celle de la prestation) ; aucune TVA supposée
}

export type Schedule = {
    id: string;
    name: string;
}

export type Term = {
    id: string;
    name: string;
}

export type Typology = {
    id: string;
    name: string;
    /** Régime de facturation électronique par défaut des clients de cette typologie (ex. Particulier → b2c). */
    einvoicingRegime?: EInvoicingRegime | null;
}

export type VatRate = {
    id: string;
    code: string;
    rate: number;
}

export type RevisionFormula = {
    id: string;
    code: string;
    formula: string;
    activityId: string;
    activityCode?: string; // For display
    activityLabel?: string; // For display
}

export type PaymentTerm = {
    id: string;
    code: string;
    deadline: string; // Libellé (ex. « 45 jours fin de mois »)
    days?: number; // Délai en jours après la date de facture
    endOfMonth?: boolean; // Échéance reportée à la fin du mois atteint
}

export type PricingRule = {
    id: string;
    activityId: string;
    rule: string;
    description: string;
    activityCode?: string; // For display purposes
    activityLabel?: string; // For display purposes
}

export type Market = {
    id: string;
    code: string;
    label: string;
    description?: string;
}


// User Management Types
export type Role = {
    id: string;
    name: string;
    /** Accès administrateur : gestion des utilisateurs et des rôles, suppressions sensibles. */
    isAdmin?: boolean;
    /** Contrathèque : valide les documents de contrat (base marché, avenants, OS, reconductions, résiliations…). */
    isContratheque?: boolean;
    /** Achats : valide les commandes au-delà du seuil « achats ». */
    isAcheteur?: boolean;
    /** Modèle de droits par module (lib/modules) : proposé aux utilisateurs du rôle ; utilisé pour ceux qui n'ont pas de droits propres. */
    modules?: string[];
}

export type UserScope = {
    companyIds: string[]; // IDs of allowed companies, or ['*'] for all
    agencyIds: string[]; // IDs of allowed agencies, or ['*'] for all
    sectorIds: string[]; // IDs of allowed sectors, or ['*'] for all
};

export type User = {
    id: string;
    name: string; // Last Name
    firstName?: string; // First Name
    email: string;
    roleId: string;
    roleName?: string; // Optional for display
    /** Droits par module (lib/modules) ; null ou absent : ceux du modèle de son rôle. */
    modules?: string[] | null;
    scope: UserScope;
    /** UID Firebase Auth rattaché à la première connexion (géré côté serveur). */
    authUid?: string | null;
    /** Responsable hiérarchique (N+1) : valide les commandes de cet utilisateur au-delà du seuil d'autovalidation. */
    managerId?: string | null;
    /** Coût horaire interne (€ / h) pour valoriser ses heures ; à défaut, celui de la société (paramètres des devis). */
    hourlyCost?: number | null;
    /** Commandes : montant (€ HT) jusqu'auquel il valide lui-même ses commandes ; à défaut, celui de la société. */
    autoValidationLimit?: number | null;
    /** Commandes : plafond (€ HT) jusqu'auquel il valide les commandes de son équipe ; à défaut, celui de la société. */
    validationLimit?: number | null;
}

// Genkit Flow Schemas
export const GenerateInvoiceInputSchema = z.object({
    contractId: z.string().describe('The ID of the contract to generate an invoice for.'),
    invoiceDate: z.string().describe("Ignorée : la facture est toujours datée du jour (ni antidatée ni postdatée)."),
    isProforma: z.boolean().describe('Whether to generate a proforma invoice instead of a final one.'),
    until: z.string().optional().describe("Facturer les échéances facturables jusqu'à cette date (AAAA-MM-JJ) ; par défaut, la date de facture."),
    selection: z.array(z.string()).max(500).optional().describe("Facturation manuelle : identifiants des échéances dues à facturer ; absent : toutes."),
});
export type GenerateInvoiceInput = z.infer<typeof GenerateInvoiceInputSchema>;

export const GenerateInvoiceOutputSchema = z.object({
    success: z.boolean(),
    invoiceId: z.string().optional(),
    invoiceNumber: z.string().optional(),
    /** Contrat « une facture par site » : toutes les factures émises (une par site). */
    invoices: z.array(z.object({ invoiceId: z.string(), invoiceNumber: z.string().optional(), site: z.string() })).optional(),
    error: z.string().optional(),
});
export type GenerateInvoiceOutput = z.infer<typeof GenerateInvoiceOutputSchema>;

export const GenerateCreditNoteInputSchema = z.object({
    invoiceIds: z.array(z.string()).describe('The IDs of the invoices to create a credit note for.'),
    reason: z.string().describe('The reason for creating the credit note.'),
    creditNoteDate: z.string().describe('The date for the credit note in ISO format.'),
});
export type GenerateCreditNoteInput = z.infer<typeof GenerateCreditNoteInputSchema>;

export const GenerateCreditNoteOutputSchema = z.object({
    success: z.boolean(),
    creditNoteId: z.string().optional(),
    creditNoteNumber: z.string().optional(),
    error: z.string().optional(),
});
export type GenerateCreditNoteOutput = z.infer<typeof GenerateCreditNoteOutputSchema>;


// Indices Types
export type Index = {
    id: string;
    code: string;
    label: string;
    unit: string;
    active: boolean;
    description?: string;
    type?: 'standard' | 'calculated';
    formula?: string;
    decimals?: number;
    /** Délai habituel de publication (jours après la fin du mois de l'indice) : estime la date de publication des valeurs qui n'en ont pas. */
    publicationDelayDays?: number | null;
    /** Reprise automatique (source, mode) ; absente : registre historique par code, sinon manuelle (lib/indices/reprise). */
    reprise?: import('@/lib/indices/reprise').RepriseIndice;
}

export type IndexValue = {
    id: string;
    indexId: string;
    period: string; // YYYY-MM
    value: number;
    lastUpdated?: string; // ISO String
    source?: string;
    comment?: string;
    /** Date de publication par la source (AAAA-MM-JJ) : saisie, ou fixée par la synchronisation (lib/indices/publication). */
    publicationDate?: string;
    /** Synchronisation : d'où vient la date de publication (flux RSS INSEE, mise à jour de la série, Journal officiel, ou jour de première lecture). */
    publicationOrigine?: 'rss' | 'source' | 'jo' | 'detection';
    /** Date et heure exactes de publication (ISO, flux RSS de l'INSEE). */
    publieLe?: string;
    /** Date de parution au Journal officiel (INSEE). */
    dateJO?: string;
    /** Synchronisation : jour où la valeur a été lue pour la première fois. */
    premiereLecture?: string;
    /** Valeur provisoire selon la source (INSEE : statut autre que définitif). */
    provisoire?: boolean;
    /** Jour de la dernière révision de la valeur par la source. */
    dateRevision?: string;
    /** Valeur saisie ou corrigée à la main : la synchronisation ne la remplace plus. */
    manuelle?: boolean;
}



export type RevisionRuleType = 'PONDERE_SIMPLE' | 'PONDERE_A_B' | 'MONO_MOIS' | 'FIXE';

export type RevisionRuleIndex = {
    indexId: string;
    coefficient: number; // Weight of the index in the formula
}

export type RevisionRule = {
    id: string;
    code: string;
    name: string;
    type: RevisionRuleType;
    nbMonths: number; // Number of months for the average (e.g., 3)
    paramA?: number; // For PONDERE_A_B (e.g., 0.05)
    paramB?: number; // For PONDERE_A_B (e.g., 0.95)
    indices: RevisionRuleIndex[];
    description?: string;
    activityId?: string;
    p1Type?: string; // 'CHAUFFAGE', 'ECS', etc.
    lagMonths?: number; // Décalage : indices des mois finissant N mois avant la révision (1 par défaut)
    decimals?: number; // Arrondi du coefficient (4 par défaut)
    rounding?: 'nearest' | 'up'; // Au plus proche (défaut) ou au supérieur (« arrondi au millième supérieur »)
    /**
     * Indice retenu : « periode » (défaut) = valeur du mois visé (mois de la révision moins le décalage) ;
     * « publication » = dernier indice publié à la date de référence (selon sa date de publication).
     */
    indexSelection?: 'periode' | 'publication';
    /** Mode « periode » : valeur du mois absente → bloquer (défaut) ou prendre la dernière valeur connue avant ce mois. */
    missingValue?: 'bloquer' | 'derniere-connue';
    /** Mode « publication » : indices publiés à la date de révision (défaut) ou à la date de facturation. */
    publicationReference?: 'revision' | 'facturation';
    /** Mode « publication » : indices connus N mois avant la date de référence (ex. connus au 01/07 pour une révision au 01/10 : 3). */
    publicationOffsetMonths?: number;
}

export type ServiceType = 'P1' | 'P2' | 'P3';

export type BillingLineType = 'CONSOMMATION' | 'PART_FIXE';

export type ServiceBillingLine = {
    lineType: BillingLineType;
    label?: string;          // Libellé personnalisé sur la facture
    vatRateId: string;       // FK vers VatRate
    annualAmount?: number;   // Montant annuel (uniquement pour PART_FIXE)
    isActive: boolean;
};

export type Service = {
    /** Ancien code analytique figé (avant les codes courts par niveau) ; plus utilisé. */
    analyticCode?: string | null;
    /** Analytique au niveau site (contrats « analytique par site ») : code externe de ce site pour cette activité. */
    analyticExternal?: string | null;
    id: string;
    contractId: string;
    siteId: string;
    activityId: string; // Link to Activity (ECS, Chauffage, Maintenance...)
    type: ServiceType; // P1, P2, P3 (Derived from Activity)

    // Settings Links
    billingTermId?: string; // Link to Term (Trimestriel, Mensuel...)
    scheduleId?: string; // Link to Schedule (Echéancier)
    pricingRuleId?: string; // Link to PricingRule
    revisionRuleId?: string; // Link to RevisionRule (sans règle : prix ferme)
    /** Ventilation de TVA en quote-parts (forfaits, immeuble mixte) ; renseignée, elle remplace `vatRateId` (lib/billing/ventilation-tva). */
    vatSplit?: { vatRateId: string; part: number; libelle?: string }[];
    revisionMonths?: number; // Révision tous les N mois (1, 3, 6, 12 ; 12 par défaut)
    revisionAnchor?: string; // Date anniversaire de révision « MM-JJ » (défaut : jour du début du contrat)
    revisionFromStart?: boolean; // Révisé dès le début du contrat (sinon prix de base jusqu'à la première révision)
    /** Révision de la prestation : celle du contrat pour son activité (défaut), la sienne, ou prix ferme. */
    revisionMode?: RevisionMode;
    /**
     * P1 : « acompte » = montant calculé (quantité annuelle × répartition du mois × prix révisé P1) ; « releve » (ECS) =
     * volume relevé chaque mois sur les compteurs ECS (index du mois − index précédent) × prix au m³ ; sinon forfait.
     */
    p1Mode?: 'forfait' | 'acompte' | 'releve' | 'dju';
    /** ECS au relevé : prix au m³ du paramétrage P1 (prix de base ECS × formule ECS) ou de la prestation (prix unitaire × sa révision). */
    p1PrixSource?: 'p1' | 'prestation';
    /** ECS au relevé : coefficient appliqué au prix chaque mois (facultatif). */
    coefficientPrix?: number;
    /** P1 au compteur : méthode du prorata d'un mois partiel. */
    p1Prorata?: 'releve_jours' | 'releve_dju' | 'jours' | 'dju';
    /** P1 au compteur : consommation d'un relevé au suivant (défaut), ou répartie par mois calendaire au prorata des jours. */
    p1Repartition?: 'releve' | 'calendaire';
    /** Chauffage au compteur en mois calendaire : consommation hors saison de chauffe facturée (défaut) ou écartée. */
    p1HorsSaison?: 'facture' | 'exclu';
    /** P1 au compteur : coefficient de gestion (aucun, celui de la prestation, celui du contrat). */
    p1CoefGestion?: 'aucun' | 'prestation' | 'contrat';

    // Financials
    price: number; // Base price or Flat rate

    // P1 Specific
    meterId?: string; // Link to Meter (if P1)

    // Validity
    startDate: string; // ISO String
    endDate: string; // ISO String

    // Identification
    externalRef?: string; // Réf. externe : code de la prestation dans un autre système
    code?: string; // code_prestation
    label?: string; // libelle

    // Typage
    energyType?: 'GAZ' | 'ELEC' | 'EAU' | 'AUTRE' | 'Gaz' | 'Electricité' | 'Réseau de chaleur' | 'Fioul' | 'Biomasse'; // type_energie
    p1Type?: 'ECS' | 'CHAUFFAGE' | 'ABONNEMENT' | 'REFACTURATION' | 'EAU_FROIDE' | 'AUTRE'; // famille du P1 (lib/p1/familles)
    /** Refacturation à l'euro l'euro : frais de gestion ajoutés au montant du fournisseur, en %. */
    refacFrais?: number | null;

    // Tarification
    unitPrice?: number; // prix_base / unit_price
    unit?: string; // unite_prix ('m3', 'MWh', '€/an', ...)
    vatRateId?: string; // id_tva
    isFixedPrice?: boolean; // Prix fixe (Oui/Non)
    moleculePrice?: number; // Prix Molécule base (si P1 et Prix fixe = oui)

    // Interest Parameters (P1 Heating)
    referenceNb?: number; // NB en MWh
    referenceDju?: number; // DJU de référence
    heatingContractType?: string; // MCI, MTI, etc.
    heatingWeatherStation?: string; // Station météo de référence
    sharingPercentage?: number; // % partagé
    interestUnitPrice?: number; // PU HT Intéressement
    settlementRuleId?: string; // Link to SettlementRule

    // Périodicité & validité
    // billingTermId already exists -> periodicite
    // startDate already exists -> date_debut
    // endDate already exists -> date_fin

    // Divers
    isActive: boolean; // actif
    comment?: string; // commentaire (alias for description)
    description?: string; // kept for backward compatibility or mapped to comment
    initialIndexValues?: ServiceInitialIndexValue[];

    // Paramètres de facturation (P1)
    includeAnnex?: boolean;          // Inclure les annexes sur la facture
    billingLines?: ServiceBillingLine[]; // Lignes de facturation avec TVA par ligne
    paymentTermDays?: number;        // Délai de règlement en jours (30, 45, 60, 90)
    conversionCoefficient?: number;  // Coefficient de conversion (ex: m³→MWh)
}

export type RevisionMode = 'contrat' | 'propre' | 'ferme';

/** Document annexe de la contrathèque (plan, inventaire, rapport, courrier…), ajouté par un administrateur. */
export type AnnexeContrat = { id: string; nom: string; categorie?: string; url: string; fichier?: string; ajoutePar: string; ajouteLe: string };

/** Révision d'une activité du contrat (règle, indices de base choisis dans les valeurs paramétrées, calendrier). */
export type ContractRevision = {
    activityId: string;
    revisionRuleId: string;
    initialIndexValues: ServiceInitialIndexValue[];
    revisionMonths?: number;
    revisionAnchor?: string; // MM-JJ
    revisionFromStart?: boolean;
};

export type ServiceInitialIndexValue = {
    indexId: string;
    valueId?: string; // ID of the selected IndexValue (optional if manually entered)
    value: number; // Snapshot of the value
    period: string; // Snapshot of the period
};

export const ExtractContractInfoInputSchema = z.object({
    documentDataUri: z.string().describe("A contract document as a data URI that must include a MIME type and use Base64 encoding. Expected format: 'data:application/pdf;base64,<encoded_data>'."),
    activities: z.array(z.object({
        id: z.string(),
        code: z.string(),
        label: z.string(),
    })).describe('List of available activities to choose from.'),
    prompt: z.string().describe('The prompt to use for the AI analysis.'),
    typologies: z.array(z.object({
        id: z.string(),
        name: z.string(),
    })).describe('List of available typologies to choose from.'),
    terms: z.array(z.object({
        id: z.string(),
        name: z.string(),
    })).describe('List of available billing terms to choose from.'),
    schedules: z.array(z.object({
        id: z.string(),
        name: z.string(),
    })).describe('List of available billing schedules to choose from.'),
});
export type ExtractContractInfoInput = z.infer<typeof ExtractContractInfoInputSchema>;

export const ExtractContractInfoOutputSchema = z.object({
    client: z.object({
        name: z.string().optional().describe("Nom du client final (ex: Copropriété Le Bastion)."),
        representativeName: z.string().optional().describe("Nom du représentant/Syndic si applicable (sinon null)."),
        address: z.string().optional().describe("Adresse du site/immeuble concerné."),
        postalCode: z.string().optional().describe("Code postal."),
        city: z.string().optional().describe("Ville."),
        clientType: z.enum(["private", "public"]).optional().describe("Type de client."),
        typologyName: z.string().optional().describe("Copropriété, Tertiaire, Industrie ou Collectivité."),
        siret: z.string().optional().describe("SIRET du client (ou du représentant si copropriété)."),
        isBe: z.boolean().optional().default(false),
        useChorus: z.boolean().optional().describe("True UNIQUEMENT si le client est une entité publique."),
        contactTechnique: z.object({
            name: z.string().optional(),
            email: z.string().optional(),
            phone: z.string().optional(),
            role: z.string().optional().describe("Titre ou fonction (ex: Gardien, Gérant, Président CS)."),
        }).optional(),
        contactFacturation: z.object({
            name: z.string().optional(),
            email: z.string().optional(),
            phone: z.string().optional(),
            role: z.string().optional().describe("Titre ou fonction (ex: Responsable comptabilité, DAF)."),
        }).optional(),
        invoicingType: z.enum(['multi-site', 'global']).optional().describe("Type de facturation (global ou multi-site)."),
    }),
    contrat: z.object({
        objet: z.string().optional().describe("Objet du contrat."),
        name: z.string().optional().describe("Nom du contrat (ex: Contrat Maintenance - Le Bastion)."),
        label: z.string().optional().describe("Libellé (ex: Chauffage & ECS)."),
        startDate: z.string().optional().describe("Date de début (YYYY-MM-DD)."),
        durationStr: z.string().optional().describe("Durée telle qu'écrite (ex: 2 ans)."),
        endDate: z.string().optional().describe("Date de fin (YYYY-MM-DD)."),
        tacitRenewal: z.boolean().optional(),
        noticePeriod: z.string().optional().describe("Préavis de résiliation."),
        baseAmountP1: z.number().optional().describe("Montant P1 HT annuel."),
        baseAmountP2: z.number().optional().describe("Montant P2 HT annuel."),
        baseAmountP3: z.number().optional().describe("Montant P3 HT annuel."),
        baseAmountP3R: z.number().optional().describe("Montant P3R HT annuel."),
        invoicingType: z.enum(['multi-site', 'global']).optional().describe("Type de facturation (global ou multi-site)."),
    }),
    sites: z.array(z.object({
        name: z.string().optional().describe("Nom du site (ex: Résidence Le Bastion, Bâtiment A...)."),
        address: z.string().optional().describe("Adresse du site."),
        postalCode: z.string().optional().describe("Code postal du site."),
        city: z.string().optional().describe("Ville du site."),
        billingSchedule: z.string().optional().describe("Périodicité de facturation (ex: Mensuel, Trimestriel)."),
        term: z.string().optional().describe("Terme de paiement (ex: Échu, Échoir)."),
        revisionP1: z.string().optional().describe("Formule de révision P1."),
        revisionP2: z.string().optional().describe("Formule de révision P2."),
        revisionP3: z.string().optional().describe("Formule de révision P3."),
        heatingReferenceDju: z.number().optional().describe("DJU de référence."),
        heatingWeatherStation: z.string().optional().describe("Station météo."),
        hasInterest: z.boolean().optional().describe("Avec intéressement ?"),
        hasHeating: z.boolean().optional().describe("Chauffage inclus ?"),
        hasECS: z.boolean().optional().describe("ECS inclus ?"),
        contractualNB: z.number().optional().describe("Valeur du NB (Nombre de Base)."),
        smallQ: z.number().optional().describe("Valeur du petit q."),
    })).optional().describe("Liste de tous les sites couverts par le contrat. Si un seul site, tableau d'un élément."),
    activityIds: z.array(z.string()).optional(),
    activitiesDetails: z.array(ActivityDetailSchema).optional(),
    /** Justificatifs : pour chaque information lue, l'extrait du document d'où elle vient. */
    preuves: z.array(z.object({
        champ: z.string(), extrait: z.string(), page: z.number().optional(), confiance: z.enum(['haute', 'moyenne', 'basse']),
    })).optional().describe("Pour chaque information lue : chemin du champ, extrait exact du document, page, confiance."),
});
export type ExtractContractInfoOutput = z.infer<typeof ExtractContractInfoOutputSchema>;


// Data Context Type
/** Collections volumineuses : chargées seulement quand un écran en a besoin, puis gardées en mémoire. */
export const LAZY_COLLECTIONS = ['indexValues', 'contacts', 'meters'] as const;
export type LazyCollectionKey = typeof LAZY_COLLECTIONS[number];
/** Collections chargées à l'ouverture : référentiels et listes de base (clients, contrats, sites, prestations). */
export const EAGER_COLLECTIONS = [
    'clients', 'sites', 'contracts', 'services', 'companies', 'agencies', 'sectors', 'activities', 'schedules', 'terms', 'typologies', 'vatRates', 'revisionFormulas',
    'revisionRules', 'paymentTerms', 'pricingRules', 'markets', 'roles', 'users', 'indices', 'meterTypes', 'settlementRules', 'weatherStations',
] as const;
export type CollectionKey = typeof EAGER_COLLECTIONS[number] | LazyCollectionKey;

export type DataContextType = {
    clients: Client[];
    contacts: Contact[]; // NEW: Contact entity
    sites: Site[];
    contracts: Contract[];
    indices: Index[];
    indexValues: IndexValue[];
    meters: Meter[];
    meterTypes: MeterType[];
    companies: Company[];
    agencies: Agency[];
    sectors: Sector[];
    activities: Activity[];
    schedules: Schedule[];
    terms: Term[];
    typologies: Typology[];
    vatRates: VatRate[];
    revisionFormulas: RevisionFormula[];
    revisionRules: RevisionRule[];
    services: Service[];
    paymentTerms: PaymentTerm[];
    pricingRules: PricingRule[];
    markets: Market[];
    roles: Role[];
    users: User[];
    settlementRules: SettlementRule[];
    weatherStations: WeatherStation[];

    /** Utilisateur réellement connecté (session serveur validée). */
    authUser: User | null;
    /** Utilisateur affiché (diffère de authUser en mode « Preview As »). */
    currentUser: User | null;
    setCurrentUser: (user: User | null) => void;
    /** Droits administrateur de l'utilisateur réellement connecté. */
    isAdmin: boolean;
    /** Droit contrathèque (validation des documents) de l'utilisateur réellement connecté. */
    isContratheque: boolean;
    /** Droit achats (validation des commandes au-delà du seuil achats) de l'utilisateur réellement connecté. */
    isAcheteur: boolean;
    /** Le client est-il dans le périmètre de l'utilisateur affiché (société, agence, secteur) ? Voir lib/perimetre. */
    voitClient: (clientId?: string | null) => boolean;
    /** Administrateur (hors affichage « en tant que ») : aucun filtre de périmètre ni de module. */
    toutVoir: boolean;
    /** Modules de l'utilisateur affiché (menu et accès aux pages). */
    modules: string[];
    isLoading: boolean;
    /**
     * Recharge les données partagées. Sans argument : tout ce qui est chargé, avec l'écran d'attente (comportement
     * historique). Avec des collections : elles seules, sans écran d'attente (l'écran reste affiché).
     */
    reloadData: (collections?: CollectionKey[]) => Promise<void>;
    /** Collections volumineuses, chargées à la demande (voir `useCollections`) : demande leur chargement. */
    demander: (collections: LazyCollectionKey[], retenir?: boolean) => void;
    /** Collections à la demande déjà chargées. */
    chargees: Partial<Record<LazyCollectionKey, boolean>>;
    login: (email: string, password: string) => Promise<void>;
    loginWithGoogle: () => Promise<void>;
    logout: () => Promise<void>;
};

