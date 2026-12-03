/**
 * Engagements juridiques (bons de commande) d'un contrat : numéro d'engagement, numéro de commande, imputation
 * budgétaire (IB), période, sites couverts (vide : tous) et PDF du bon de commande. Stockés dans
 * `contract.chorus.legalCommitments` (lus aussi par les imports et l'API) ; choix à une date et pour un site :
 * `legalCommitmentAt` (lib/einvoicing). Utilisés par Chorus Pro, les pièces jointes et le récapitulatif par site.
 */
import type { ChorusLegalCommitment } from '@/lib/types';

/** Engagements à enregistrer : lignes complètes, sans champ vide ni `undefined` (refusé par Firestore), triés. */
export function normaliserEngagements(list: ChorusLegalCommitment[]): ChorusLegalCommitment[] {
    return list
        .filter(c => c.number?.trim() && c.startDate)
        .map(c => ({
            number: c.number.trim(),
            startDate: c.startDate,
            ...(c.endDate && { endDate: c.endDate }),
            ...(c.orderNumber?.trim() && { orderNumber: c.orderNumber.trim() }),
            ...(c.budgetLine?.trim() && { budgetLine: c.budgetLine.trim() }),
            ...(c.siteIds?.length && { siteIds: [...c.siteIds].sort() }),
            ...(c.comment?.trim() && { comment: c.comment.trim() }),
            ...(c.piece && { piece: c.piece }),
        }))
        .sort((a, b) => a.startDate.localeCompare(b.startDate) || a.number.localeCompare(b.number));
}

/** Engagements de même portée (tous les sites, ou un site en commun) dont les périodes se recouvrent. */
export function recouvrements(list: ChorusLegalCommitment[], nomSite: (id: string) => string = id => id): string[] {
    const l = list.filter(c => c.number?.trim() && c.startDate);
    const out: string[] = [];
    for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
        const [a, b] = [l[i], l[j]];
        const ta = a.siteIds ?? [], tb = b.siteIds ?? [];
        const communs = ta.length && tb.length ? ta.filter(s => tb.includes(s)) : [];
        const memePortee = (!ta.length && !tb.length) || communs.length > 0;
        if (!memePortee) continue;
        if (a.startDate <= (b.endDate ?? '9999-12-31') && b.startDate <= (a.endDate ?? '9999-12-31')) {
            out.push(`Les engagements ${a.number.trim()} et ${b.number.trim()} se recouvrent${communs.length ? ` (${communs.map(nomSite).join(', ')})` : ''} : le plus récent sera retenu.`);
        }
    }
    return out;
}
