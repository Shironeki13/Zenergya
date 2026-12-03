/**
 * Récapitulatif par site (annexe générée d'une facture), sur le modèle attendu par les collectivités (Ville de
 * Marseille) : par site et par activité, forfait annuel de base, montant de la période au prix de base, forfait
 * annuel révisé, impact de la révision, montants HT et TTC de la période ; et, si un engagement juridique (bon de
 * commande) couvre la facture, le montant du bon de commande sur sa durée, le TTC déjà facturé facture par facture
 * et le reste à facturer. Calcul pur.
 */
import { roundCents, sumCents } from '@/lib/money';
import { legalCommitmentAt } from '@/lib/einvoicing';
import type { ChorusLegalCommitment, InvoiceLineItem } from '@/lib/types';

export type FactureRecap = {
    id: string;
    numero: string;
    date: string;
    lignes: InvoiceLineItem[];
    /** TVA unique de la facture (fraction, ex. 0,2) quand les lignes n'ont pas leur taux. */
    taxRate?: number;
};

export type EngagementRecap = { numero: string; debut: string; fin?: string; commande?: string; ib?: string; mois: number };

export type LigneRecap = {
    siteId: string;
    site: string;
    numeroSite?: string;
    activite: string;
    /** Forfait annuel HT au prix de base (prestation), sinon extrapolé de la période (`annuelEstime`). */
    annuelBase: number;
    annuelEstime?: boolean;
    periodeBase: number;
    coefficient?: number;
    annuelRevise: number;
    impact: number;
    periodeHT: number;
    periodeTTC: number;
    tauxTva: number;
    /** Engagement juridique du site (propre au site, sinon celui de tous les sites) en vigueur à la date de la facture. */
    engagement?: EngagementRecap;
    /** Bon de commande : montant sur sa durée (forfait révisé × mois / 12), facturé (TTC) par facture, reste. */
    engagementHT?: number;
    engagementTTC?: number;
    factureTTC?: Record<string, number>;
    resteTTC?: number;
};

export type RecapSites = {
    lignes: LigneRecap[];
    /** Factures de l'engagement (colonnes « TTC facture »), dans l'ordre, la facture courante comprise. */
    factures: { id: string; numero: string; date: string }[];
    /** Engagement commun à toutes les lignes (en-tête) ; sinon, un par ligne. */
    engagement?: EngagementRecap;
    totaux: Omit<LigneRecap, 'siteId' | 'site' | 'activite' | 'numeroSite' | 'coefficient' | 'tauxTva' | 'annuelEstime' | 'engagement'>;
};

/** Nombre de mois (au demi-mois près) d'une période, fin incluse : 01/01 → 30/09 = 9. */
export function moisDe(debut: string, fin: string): number {
    const jours = Math.round((Date.parse(fin) - Date.parse(debut)) / 86_400_000) + 1;
    return Math.round(jours / 30.4375 * 2) / 2;
}

const taux = (l: InvoiceLineItem, f: { taxRate?: number }) => l.vatRate ?? (f.taxRate !== undefined ? (f.taxRate > 1 ? f.taxRate : f.taxRate * 100) : 20);
const ttc = (ht: number, t: number) => roundCents(ht * (1 + t / 100));
const cle = (l: InvoiceLineItem) => `${l.siteId ?? ''}|${l.activityCode}`;

/**
 * Récapitulatif d'une facture. `annuels` : forfait annuel HT de base par prestation (serviceId). `sites` : nom et
 * numéro des sites. `engagements` : engagements juridiques du contrat (par site ou pour tous) ; `autres` : factures
 * émises du contrat (hors celle-ci) pour le suivi du bon de commande.
 */
export function recapSites(
    facture: FactureRecap,
    opts: { annuels?: Record<string, number>; sites?: Record<string, { nom: string; numero?: string }>; engagements?: ChorusLegalCommitment[]; autres?: FactureRecap[] } = {},
): RecapSites {
    const groupes = new Map<string, InvoiceLineItem[]>();
    for (const l of facture.lignes) {
        if (!(l.total || l.baseAmount)) continue;
        groupes.set(cle(l), [...(groupes.get(cle(l)) ?? []), l]);
    }
    const engagementDe = (siteId: string): EngagementRecap | undefined => {
        const c = legalCommitmentAt(opts.engagements, facture.date, siteId || undefined);
        return c && { numero: c.number, debut: c.startDate, ...(c.endDate && { fin: c.endDate }), ...(c.orderNumber && { commande: c.orderNumber }), ...(c.budgetLine && { ib: c.budgetLine }),
            mois: moisDe(c.startDate, c.endDate ?? `${c.startDate.slice(0, 4)}-12-31`) };
    };
    const dans = (e: EngagementRecap) => (l: InvoiceLineItem) => (l.periodEndDate ?? '9999') >= e.debut && (l.periodStartDate ?? '0000') <= (e.fin ?? '9999-12-31');
    const parGroupe = new Map([...groupes.keys()].map(k => [k, engagementDe(k.split('|')[0])]));
    const engages = [...parGroupe.entries()].filter(([, e]) => e);
    // Factures suivies : émises au plus tard à la date de celle-ci, avec une ligne dans l'engagement d'un site.
    const factures = engages.length ? [...(opts.autres ?? []).filter(f => f.id !== facture.id && f.date <= facture.date
        && engages.some(([k, e]) => f.lignes.some(l => cle(l) === k && dans(e!)(l)))), facture]
        .sort((a, b) => a.date.localeCompare(b.date) || a.numero.localeCompare(b.numero)) : [facture];

    const lignes: LigneRecap[] = [];
    for (const [k, ls] of groupes) {
        const [siteId, activite] = k.split('|');
        const periodeBase = sumCents(ls.map(l => l.baseAmount ?? l.total));
        const periodeHT = sumCents(ls.map(l => l.total));
        const coefs = [...new Set(ls.map(l => l.revision?.coefficient).filter((c): c is number => c !== undefined))];
        const coefficient = coefs.length === 1 ? coefs[0] : undefined;
        const services = [...new Set(ls.map(l => l.serviceId).filter((s): s is string => !!s))];
        const connus = services.length > 0 && services.every(s => opts.annuels?.[s] !== undefined);
        const debut = ls.map(l => l.periodStartDate).filter(Boolean).sort()[0], fin = ls.map(l => l.periodEndDate).filter(Boolean).sort().at(-1);
        const moisPeriode = debut && fin ? moisDe(debut, fin) : 0;
        const annuelBase = connus ? sumCents(services.map(s => opts.annuels![s])) : moisPeriode ? roundCents(periodeBase * 12 / moisPeriode) : 0;
        const annuelRevise = roundCents(annuelBase * (coefficient ?? (periodeBase ? periodeHT / periodeBase : 1)));
        const t = taux(ls[0], facture);
        const site = opts.sites?.[siteId];
        const l: LigneRecap = {
            siteId, site: site?.nom ?? ls[0].siteName ?? (siteId ? siteId : 'Tous les sites'), ...(site?.numero && { numeroSite: site.numero }),
            activite, annuelBase, ...(!connus && { annuelEstime: true }), periodeBase, ...(coefficient !== undefined && { coefficient }),
            annuelRevise, impact: roundCents(periodeHT - periodeBase), periodeHT, periodeTTC: ttc(periodeHT, t), tauxTva: t,
        };
        const eng = parGroupe.get(k);
        if (eng) {
            l.engagement = eng;
            l.engagementHT = roundCents(annuelRevise * eng.mois / 12);
            l.engagementTTC = ttc(l.engagementHT, t);
            l.factureTTC = Object.fromEntries(factures.map(f => [f.id, sumCents(f.lignes.filter(x => cle(x) === k && dans(eng)(x)).map(x => ttc(x.total, taux(x, f))))]));
            l.resteTTC = roundCents(l.engagementTTC - sumCents(Object.values(l.factureTTC)));
        }
        lignes.push(l);
    }
    lignes.sort((a, b) => a.site.localeCompare(b.site, 'fr') || a.activite.localeCompare(b.activite));

    const somme = (f: (l: LigneRecap) => number | undefined) => sumCents(lignes.map(f).map(v => v ?? 0));
    const totaux: RecapSites['totaux'] = {
        annuelBase: somme(l => l.annuelBase), periodeBase: somme(l => l.periodeBase), annuelRevise: somme(l => l.annuelRevise),
        impact: somme(l => l.impact), periodeHT: somme(l => l.periodeHT), periodeTTC: somme(l => l.periodeTTC),
        ...(engages.length > 0 && {
            engagementHT: somme(l => l.engagementHT), engagementTTC: somme(l => l.engagementTTC), resteTTC: somme(l => l.resteTTC),
            factureTTC: Object.fromEntries(factures.map(f => [f.id, somme(l => l.factureTTC?.[f.id])])),
        }),
    };
    // Un seul engagement pour toutes les lignes : en-tête ; sinon colonnes par ligne.
    const uniques = new Set(lignes.map(l => JSON.stringify(l.engagement ?? null)));
    const commun = uniques.size === 1 ? lignes[0]?.engagement : undefined;
    return { lignes, factures: factures.map(f => ({ id: f.id, numero: f.numero, date: f.date })), ...(commun && { engagement: commun }), totaux };
}
