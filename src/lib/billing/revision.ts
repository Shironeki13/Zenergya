import { calculateIndexValue } from '@/lib/calculations';
import type { Index, IndexValue, RevisionRule, ServiceInitialIndexValue } from '@/lib/types';

/**
 * Révision des prix des prestations (calcul pur).
 *
 * - **Source unique** : la règle de révision de la prestation (`revisionRuleId`) et ses valeurs de base (I0, avec
 *   leur mois). Sans règle : prix ferme. Les révisions portées par les sites ou les contrats ne sont pas appliquées.
 * - **Dates de révision** : tous les `revisionMonths` mois (12 par défaut) à partir de la date anniversaire
 *   (`revisionAnchor` « MM-JJ », sinon le jour du début du contrat). Le prix d'un jour est celui de la dernière
 *   révision à cette date ; une échéance qui chevauche une révision est coupée en deux. Avant la première date de
 *   révision qui suit le début du contrat : prix de base (sauf `revisionFromStart` : révisé dès le début).
 * - **Indices datés** : à une date de révision D, l'indice courant d'un indice est la moyenne des `nbMonths` mois
 *   consécutifs qui finissent `lagMonths` mois avant le mois de D (1 par défaut : « dernier mois avant la
 *   révision »). Un mois manquant bloque (aucun coefficient supposé). Le résultat ne dépend donc que de la date de
 *   révision : il est reproductible.
 * - **Coefficient** : FIXE = 1 ; MONO_MOIS et PONDERE_SIMPLE = Σ coeff × In / I0 ; PONDERE_A_B = a + b × Σ ;
 *   arrondi à `decimals` décimales (4 par défaut), au plus proche ou au supérieur (`rounding: 'up'`, ex. « arrondi au
 *   millième supérieur » : 3 décimales).
 */

export type RevisionIndexDetail = {
    code: string;
    /** Mois de l'indice courant (AAAA-MM), moyenne de leurs valeurs. */
    periods: string[];
    value: number;
    base: number;
    basePeriod: string;
};

export type RevisionSnapshot = {
    /** Date de révision (AAAA-MM-JJ). */
    date: string;
    coefficient: number;
    rule: string;
    indices: RevisionIndexDetail[];
};

export type RevisionConfig = {
    rule: RevisionRule;
    base: ServiceInitialIndexValue[];
    months: number;
    /** Premier jour de la série de révisions (date anniversaire dans l'année du début du contrat). */
    anchor: string;
    /** Début du contrat : avant la première révision qui le suit, prix de base (sauf `fromStart`). */
    start: string;
    fromStart: boolean;
};

const pad = (n: number) => String(n).padStart(2, '0');
const monthOf = (day: string) => day.slice(0, 7);
/** Mois (AAAA-MM) décalé de n mois. */
export function addMonthsToPeriod(period: string, n: number): string {
    const [y, m] = period.split('-').map(Number);
    const total = y * 12 + (m - 1) + n;
    return `${Math.floor(total / 12)}-${pad((total % 12) + 1)}`;
}
const addMonthsDay = (day: string, n: number) => {
    const [y, m, d] = day.split('-').map(Number);
    const target = new Date(Date.UTC(y, m - 1 + n, 1));
    const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
    return `${target.getUTCFullYear()}-${pad(target.getUTCMonth() + 1)}-${pad(Math.min(d, last))}`;
};

/** « MM-JJ » (ou « JJ/MM ») lu ; null si invalide. */
export function parseAnchor(text: string | undefined | null): string | null {
    const t = String(text ?? '').trim();
    let m = /^(\d{1,2})-(\d{1,2})$/.exec(t);
    let month: number, day: number;
    if (m) [month, day] = [Number(m[1]), Number(m[2])];
    else if ((m = /^(\d{1,2})\/(\d{1,2})$/.exec(t))) [day, month] = [Number(m[1]), Number(m[2])];
    else return null;
    if (month < 1 || month > 12 || day < 1 || day > new Date(Date.UTC(2001, month, 0)).getUTCDate()) return null;
    return `${pad(month)}-${pad(day)}`;
}

/** Configuration de révision d'une prestation ; null si prix ferme (pas de règle). */
type ReglageRevision = { revisionRuleId?: string; initialIndexValues?: ServiceInitialIndexValue[]; revisionMonths?: number; revisionAnchor?: string; revisionFromStart?: boolean };

/**
 * Réglage de révision d'une prestation : le sien si elle a une règle, sinon celui de son activité sur le contrat
 * (`source` dit d'où il vient). Aucun : prix ferme.
 */
export function reglageRevision(
    service: ReglageRevision & { activityId?: string; revisionMode?: 'contrat' | 'propre' | 'ferme' },
    revisionsContrat: (ReglageRevision & { activityId: string })[] | undefined,
): (ReglageRevision & { source: 'prestation' | 'contrat' }) | null {
    if (service.revisionMode === 'ferme') return null;
    // Sans mode (données antérieures) : une règle sur la prestation vaut « propre ».
    if (service.revisionMode !== 'contrat' && service.revisionRuleId) return { ...service, source: 'prestation' };
    const r = (revisionsContrat ?? []).find(x => x.activityId === service.activityId && x.revisionRuleId);
    return r ? { ...r, source: 'contrat' } : null;
}

export function revisionConfig(
    service: { revisionRuleId?: string; initialIndexValues?: ServiceInitialIndexValue[]; revisionMonths?: number; revisionAnchor?: string; revisionFromStart?: boolean },
    contractStart: string, rules: RevisionRule[],
): RevisionConfig | { error: string } | null {
    if (!service.revisionRuleId) return null;
    const rule = rules.find(r => r.id === service.revisionRuleId);
    if (!rule) return { error: 'règle de révision introuvable (paramétrage)' };
    const months = service.revisionMonths ?? 12;
    if (![1, 3, 6, 12].includes(months)) return { error: `révision tous les ${months} mois : 1, 3, 6 ou 12 attendu` };
    const anchorMd = service.revisionAnchor ? parseAnchor(service.revisionAnchor) : contractStart.slice(5);
    if (!anchorMd) return { error: `date anniversaire de révision « ${service.revisionAnchor} » invalide (MM-JJ)` };
    return {
        rule, base: service.initialIndexValues ?? [], months, anchor: `${contractStart.slice(0, 4)}-${anchorMd}`,
        start: contractStart, fromStart: !!service.revisionFromStart,
    };
}

/** Date de la révision en vigueur un jour donné (la dernière de la série à cette date). */
export function revisionDateAt(config: Pick<RevisionConfig, 'months' | 'anchor'>, day: string): string {
    let k = Math.floor(((Date.parse(day) - Date.parse(config.anchor)) / 86_400_000) / (config.months * 31)) - 1;
    while (addMonthsDay(config.anchor, (k + 1) * config.months) <= day) k++;
    while (addMonthsDay(config.anchor, k * config.months) > day) k--;
    return addMonthsDay(config.anchor, k * config.months);
}

/** Révision en vigueur un jour donné ; null : prix de base (avant la première révision qui suit le début du contrat). */
export function revisionInForce(config: Pick<RevisionConfig, 'months' | 'anchor' | 'start' | 'fromStart'>, day: string): string | null {
    const d = revisionDateAt(config, day);
    return d <= config.start && !config.fromStart ? null : d;
}

/** Dates de révision strictement comprises dans ]début, fin]. */
export function revisionDatesWithin(config: Pick<RevisionConfig, 'months' | 'anchor'>, start: string, end: string): string[] {
    const out: string[] = [];
    let d = revisionDateAt(config, start);
    for (let i = 0; i < 400; i++) {
        d = addMonthsDay(d, config.months);
        if (d > end) break;
        if (d > start) out.push(d);
    }
    return out;
}

/** Valeur d'un indice pour un mois : stockée, sinon calculée (indice calculé). */
function indexValueAt(index: Index | undefined, indexId: string, period: string, indices: Index[], values: IndexValue[]): number | null {
    const stored = values.find(v => v.indexId === indexId && v.period === period);
    if (stored) return stored.value;
    if (index?.type === 'calculated' && index.formula) return calculateIndexValue(index.formula, period, indices, values, index.decimals ?? 4);
    return null;
}

/** Date de publication d'une valeur : connue, sinon estimée (fin du mois + délai habituel de l'indice) ; null : inconnue. */
export function datePublicationValeur(v: Pick<IndexValue, 'period' | 'publicationDate'>, index?: Pick<Index, 'publicationDelayDays'>): string | null {
    if (v.publicationDate) return v.publicationDate.slice(0, 10);
    if (index?.publicationDelayDays === undefined || index.publicationDelayDays === null) return null;
    const [y, m] = v.period.split('-').map(Number);
    const fin = new Date(Date.UTC(y, m, 0));
    fin.setUTCDate(fin.getUTCDate() + Number(index.publicationDelayDays));
    return fin.toISOString().slice(0, 10);
}

/**
 * Coefficient de révision à une date ; erreur explicite si une donnée manque. `jourFacturation` : date de la facture
 * (règles « dernier indice publié à la date de facturation »).
 */
export function revisionAt(config: RevisionConfig, date: string, indices: Index[], values: IndexValue[], jourFacturation?: string): RevisionSnapshot | { error: string } {
    const { rule } = config;
    const decimals = rule.decimals ?? 4;
    if (rule.type === 'FIXE') return { date, coefficient: 1, rule: rule.code, indices: [] };
    const lag = rule.lagMonths ?? 1;
    const nb = Math.max(1, rule.nbMonths || 1);
    const publication = rule.indexSelection === 'publication';
    const ref0 = publication && rule.publicationReference === 'facturation' && jourFacturation && jourFacturation > date ? jourFacturation : date;
    // « Indices connus N mois avant » : la date de référence recule d'autant (révision au 01/10, connus au 01/07).
    const reference = publication && rule.publicationOffsetMonths ? addMonthsDay(ref0, -rule.publicationOffsetMonths) : ref0;
    const fr = (d: string) => d.split('-').reverse().join('/');
    const details: RevisionIndexDetail[] = [];
    let weighted = 0;
    for (const ri of rule.indices) {
        const index = indices.find(i => i.id === ri.indexId);
        const code = index?.code ?? ri.indexId;
        const base = config.base.find(b => b.indexId === ri.indexId);
        if (!base || !(base.value > 0)) return { error: `valeur de base (I0) de l'indice ${code} non renseignée sur la prestation` };
        const stockees = values.filter(v => v.indexId === ri.indexId);
        let periods: string[];
        if (publication) {
            // Dernier indice publié à la date de référence ; la moyenne porte sur les mois qui finissent à celui-ci.
            const publiees = stockees.filter(v => { const p = datePublicationValeur(v, index); return p !== null && p <= reference; });
            const derniere = publiees.map(v => v.period).sort().at(-1);
            if (!derniere) {
                const inconnues = stockees.some(v => datePublicationValeur(v, index) === null);
                return { error: `indice ${code} : aucune valeur publiée au ${fr(reference)}${inconnues ? ' (dates de publication inconnues : renseignez le délai de publication de l\'indice)' : ''}` };
            }
            periods = Array.from({ length: nb }, (_, i) => addMonthsToPeriod(derniere, i - nb + 1));
        } else {
            const last = addMonthsToPeriod(monthOf(date), -lag);
            periods = Array.from({ length: nb }, (_, i) => addMonthsToPeriod(last, i - nb + 1));
            // Mois absent : dernière valeur connue avant ce mois, si la règle le permet.
            if (rule.missingValue === 'derniere-connue') {
                periods = periods.map(p => (indexValueAt(index, ri.indexId, p, indices, values) !== null ? p : stockees.map(v => v.period).filter(x => x < p).sort().at(-1) ?? p));
            }
        }
        const monthly = periods.map(p => indexValueAt(index, ri.indexId, p, indices, values));
        const missing = periods.filter((_, i) => monthly[i] === null);
        if (missing.length) return { error: `indice ${code} sans valeur pour ${missing.join(', ')} (révision du ${fr(date)})` };
        const value = (monthly as number[]).reduce((a, b) => a + b, 0) / nb;
        details.push({ code, periods, value: Math.round(value * 1e6) / 1e6, base: base.value, basePeriod: base.period });
        weighted += ri.coefficient * (value / base.value);
    }
    if (details.length === 0) return { error: `règle ${rule.code} sans indice` };
    const raw = rule.type === 'PONDERE_A_B' ? (rule.paramA ?? 0) + (rule.paramB ?? 1) * weighted : weighted;
    const factor = 10 ** decimals;
    // Au supérieur : la marge absorbe les erreurs de virgule flottante (1,047 calculé 1,0470000001 reste 1,047).
    const arrondi = rule.rounding === 'up' ? Math.ceil(raw * factor - 1e-9) / factor : Math.round(raw * factor) / factor;
    return { date, coefficient: arrondi, rule: rule.code, indices: details };
}

/** Texte court du coefficient pour la facture. */
export function revisionText(r: RevisionSnapshot): string {
    const coef = r.coefficient.toLocaleString('fr-FR', { minimumFractionDigits: 4, maximumFractionDigits: 6 });
    const idx = r.indices.map(i => `${i.code} ${i.periods.length > 1 ? `moy. ${i.periods[0]}→${i.periods[i.periods.length - 1]}` : i.periods[0]} : `
        + `${i.value.toLocaleString('fr-FR')} / base ${i.basePeriod} : ${i.base.toLocaleString('fr-FR')}`).join(' ; ');
    // Prix en vigueur sur la période (et non une révision faite par cette facture) : date de la révision, règle, coefficient.
    return `prix révisé au ${r.date.split('-').reverse().join('/')} (${r.rule}, coefficient ${coef}${idx ? ` : ${idx}` : ''})`;
}

// --- Présentation en clair (écrans de paramétrage) ---

const MOIS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const nb = (v: number) => v.toLocaleString('fr-FR', { maximumFractionDigits: 6 }).replace(/[  ]/g, ' ');

/** Formule d'une règle, lisible : « Prix = Prix₀ × (0,15 + 0,85 × ICHT-TS / ICHT-TS₀) ». */
export function formuleEnClair(rule: Pick<RevisionRule, 'type' | 'paramA' | 'paramB' | 'indices'>, indices: Pick<Index, 'id' | 'code'>[]): string {
    if (rule.type === 'FIXE') return 'Prix ferme : le prix ne varie pas.';
    const termes = rule.indices.map(ri => {
        const c = indices.find(i => i.id === ri.indexId)?.code ?? '?';
        return `${ri.coefficient === 1 ? '' : `${nb(ri.coefficient)} × `}${c} / ${c}₀`;
    });
    const somme = termes.length > 1 ? `(${termes.join(' + ')})` : termes[0] ?? '?';
    if (rule.type === 'PONDERE_A_B') return `Prix = Prix₀ × (${nb(rule.paramA ?? 0)} + ${(rule.paramB ?? 1) === 1 ? (termes.length > 1 ? somme.slice(1, -1) : somme) : `${nb(rule.paramB!)} × ${somme}`})`;
    return `Prix = Prix₀ × ${termes.length > 1 ? somme : `(${somme})`}`;
}

/** Quel indice est pris à chaque révision, lisible ; avec la date anniversaire, le mois nommé (« décembre »). */
export function indiceEnClair(rule: Pick<RevisionRule, 'type' | 'nbMonths' | 'lagMonths' | 'decimals' | 'rounding' | 'indexSelection' | 'missingValue' | 'publicationReference' | 'publicationOffsetMonths'>, anchorMd?: string | null): string {
    if (rule.type === 'FIXE') return '';
    const lag = rule.lagMonths ?? 1, n = Math.max(1, rule.nbMonths || 1);
    const arrondiTexte = `coefficient arrondi à ${rule.decimals ?? 4} décimales${rule.rounding === 'up' ? ', au supérieur' : ''}.`;
    if (rule.indexSelection === 'publication') {
        const n0 = rule.publicationOffsetMonths ?? 0;
        const base = rule.publicationReference === 'facturation' ? 'la date de la facture (la première après la révision)' : 'la date de révision';
        const ref = n0 > 0 ? `${n0} mois avant ${base} (indices connus à cette date)` : `à ${base}`;
        return `${n === 1 ? 'Dernier indice publié' : `Moyenne des ${n} derniers mois publiés`} ${ref} ; ${arrondiTexte}`;
    }
    const mois = anchorMd ? MOIS_FR[(Number(anchorMd.slice(0, 2)) - 1 - lag + 120) % 12] : null;
    const quand = lag === 0 ? 'du mois de la révision' : lag === 1 ? 'du mois qui précède la révision' : `de ${lag} mois avant le mois de la révision`;
    const indice = n === 1 ? `Indice ${quand}${mois ? ` (${mois})` : ''}` : `Moyenne des ${n} mois finissant ${lag === 0 ? 'le mois de la révision' : lag === 1 ? 'le mois qui précède la révision' : `${lag} mois avant la révision`}${mois ? ` (jusqu'à ${mois})` : ''}`;
    return `${indice}${rule.missingValue === 'derniere-connue' ? ' (à défaut, la dernière valeur connue avant)' : ''} ; ${arrondiTexte}`;
}

/** Calendrier lisible : « Révisé chaque 01/01 (tous les 12 mois), première révision le 01/01/2024 ; prix de base avant ». */
export function calendrierEnClair(r: { revisionMonths?: number; revisionAnchor?: string; revisionFromStart?: boolean }, contractStart?: string | null): string {
    const months = r.revisionMonths ?? 12;
    const md = r.revisionAnchor ? parseAnchor(r.revisionAnchor) : contractStart ? contractStart.slice(5) : null;
    const jjmm = md ? `${md.slice(3)}/${md.slice(0, 2)}` : 'à la date anniversaire du contrat';
    const rythme = months === 12 ? `chaque ${jjmm}` : `tous les ${months} mois à partir du ${jjmm}`;
    let premiere = '';
    if (contractStart && md && !r.revisionFromStart) {
        const config = { months, anchor: `${contractStart.slice(0, 4)}-${md}` };
        const d = revisionDatesWithin(config, contractStart, '9999-12-31').find(x => x > contractStart);
        if (d) premiere = `, première révision le ${d.split('-').reverse().join('/')} (prix de base avant)`;
    }
    return `Révisé ${rythme}${r.revisionFromStart ? ', dès le début du contrat' : premiere}.`;
}
