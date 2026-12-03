/**
 * Fiche de révision des prix (annexe générée d'une facture), à partir des révisions figées sur ses lignes
 * (`lineItem.revision` : date, règle, coefficient, indices courants et de base). Calcul pur.
 *
 * Une section par révision appliquée (règle, date, coefficient) : formule, indices retenus (valeur de base et
 * valeur courante, mois), calcul du coefficient avant et après arrondi, lignes concernées (montant de base,
 * montant révisé, impact).
 */
import type { Index, InvoiceLineItem, RevisionRule } from '@/lib/types';
import { formuleEnClair, indiceEnClair } from './revision';

export type TermeFiche = { code: string; libelle?: string; poids: number; base: number; moisBase: string; courant: number; moisCourants: string[]; rapport: number };
export type LigneFiche = { libelle: string; site?: string; debut?: string; fin?: string; base: number; revise: number };
export type SectionFiche = {
    regle: string;
    nomRegle?: string;
    date: string;
    formule?: string;
    choixIndices?: string;
    /** Partie fixe (formule a + b × Σ). */
    fixe?: number;
    variable?: number;
    termes: TermeFiche[];
    /** Coefficient recalculé avant arrondi (null : règle introuvable dans le paramétrage). */
    brut: number | null;
    coefficient: number;
    arrondi?: string;
    lignes: LigneFiche[];
};

const rond = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;
const cents = (v: number) => Math.round(v * 100) / 100;

/** Sections de la fiche ; vide si aucune ligne n'est révisée. */
export function ficheRevision(lignes: InvoiceLineItem[], regles: RevisionRule[], indices: Pick<Index, 'id' | 'code' | 'label'>[]): SectionFiche[] {
    const groupes = new Map<string, SectionFiche>();
    for (const l of lignes) {
        const r = l.revision;
        if (!r || !r.indices.length) continue;
        const cle = `${r.rule}|${r.date}|${r.coefficient}`;
        let s = groupes.get(cle);
        if (!s) {
            const regle = regles.find(x => x.code === r.rule);
            const poidsDe = (code: string) => {
                const id = indices.find(i => i.code === code)?.id;
                return regle?.indices.find(ri => ri.indexId === id || ri.indexId === code)?.coefficient;
            };
            const termes = r.indices.map(i => ({
                code: i.code, libelle: indices.find(x => x.code === i.code)?.label, poids: poidsDe(i.code) ?? NaN,
                base: i.base, moisBase: i.basePeriod, courant: i.value, moisCourants: i.periods, rapport: rond(i.value / i.base, 6),
            }));
            const complet = !!regle && termes.every(t => Number.isFinite(t.poids));
            const somme = termes.reduce((a, t) => a + t.poids * (t.courant / t.base), 0);
            const ab = regle?.type === 'PONDERE_A_B';
            s = {
                regle: r.rule, ...(regle?.name && { nomRegle: regle.name }), date: r.date,
                // Indice « ₀ » (absent des polices PDF standard) : « de base ».
                ...(regle && { formule: formuleEnClair(regle, indices).replace(/Prix = Prix₀/, 'Prix révisé = prix de base').replace(/(\S+) \/ \1₀/g, '$1 / $1 de base'), choixIndices: indiceEnClair(regle) }),
                ...(ab && { fixe: regle!.paramA ?? 0, variable: regle!.paramB ?? 1 }),
                termes,
                brut: complet ? rond(ab ? (regle!.paramA ?? 0) + (regle!.paramB ?? 1) * somme : somme, 6) : null,
                coefficient: r.coefficient,
                ...(regle && { arrondi: `${regle.decimals ?? 4} décimales${regle.rounding === 'up' ? ', au supérieur' : ', au plus proche'}` }),
                lignes: [],
            };
            groupes.set(cle, s);
        }
        const base = l.baseAmount ?? (r.coefficient ? cents(l.total / r.coefficient) : l.total);
        s.lignes.push({ libelle: l.description, ...(l.siteName && { site: l.siteName }), ...(l.periodStartDate && { debut: l.periodStartDate }), ...(l.periodEndDate && { fin: l.periodEndDate }), base, revise: l.total });
    }
    return [...groupes.values()].sort((a, b) => a.date.localeCompare(b.date) || a.regle.localeCompare(b.regle));
}

/** Calcul détaillé lisible : « 0,15 + 0,6 × 132,4 / 125,3 + 0,25 × … = 1,056337 → 1,057 ». */
export function calculEnClair(s: SectionFiche): string {
    const n = (v: number, d = 6) => v.toLocaleString('fr-FR', { maximumFractionDigits: d }).replace(/[  ]/g, ' ');
    const termes = s.termes.map(t => `${Number.isFinite(t.poids) && t.poids !== 1 ? `${n(t.poids)} × ` : ''}${n(t.courant)} / ${n(t.base)}`);
    const somme = termes.join(' + ');
    const expr = s.fixe !== undefined ? `${n(s.fixe)} + ${s.variable === 1 ? '' : `${n(s.variable!)} × `}${s.termes.length > 1 && s.variable !== 1 ? `(${somme})` : somme}` : somme;
    return s.brut === null ? `${expr} : ${n(s.coefficient)}` : `${expr} = ${n(s.brut)}${s.brut !== s.coefficient ? `, arrondi à ${n(s.coefficient)}` : ''}`;
}
