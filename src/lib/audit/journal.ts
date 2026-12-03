/**
 * Journal des modifications (logique pure) : collections journalisées, champs techniques, écart avant → après
 * lisible (dates en ISO, valeurs calculées, objets abrégés).
 */

/** Collections dont chaque création, modification et suppression est journalisée (avec les champs avant → après). */
export const COLLECTIONS_JOURNALISEES = new Set([
    'clients', 'contracts', 'sites', 'services', 'meters', 'tiers', 'users', 'roles',
    'companies', 'agencies', 'sectors', 'activities', 'vatRates', 'paymentTerms', 'terms', 'schedules', 'typologies', 'markets',
    'revisionRules', 'revisionFormulas', 'pricingRules', 'indices', 'meterTypes', 'profilsExportComptable', 'exportsComptables',
]);

/** Collections sans marquage créé / modifié (techniques). */
export const EXCLUES_DU_MARQUAGE = new Set(['journal', 'config']);

/** Champs techniques ignorés dans l'écart. */
const TECHNIQUES = new Set(['createdAt', 'createdBy', 'updatedAt', 'updatedBy', 'expireAt', 'analyticExternalAt', 'analyticExternalBy']);

export type ChampModifie = { avant: unknown; apres: unknown };
export type EntreeJournal = {
    collection: string; docId: string; action: 'creation' | 'modification' | 'suppression';
    par: string; le: string;
    champs: Record<string, ChampModifie>;
};

const MAX = 300;
const court = (t: string) => (t.length > MAX ? `${t.slice(0, MAX)}…` : t);

/** Valeur enregistrable et lisible : dates en ISO, valeurs calculées signalées, objets et listes abrégés. */
export function valeurLisible(v: unknown): unknown {
    if (v === undefined || v === null) return null;
    if (typeof v === 'string') return court(v);
    if (typeof v === 'number' || typeof v === 'boolean') return v;
    if (v instanceof Date) return v.toISOString();
    const o = v as { toDate?: () => Date; constructor?: { name?: string }; methodName?: string };
    if (typeof o.toDate === 'function') return o.toDate().toISOString();
    if (o.constructor?.name?.endsWith('Transform') || typeof o.methodName === 'string' || o.constructor?.name === 'FieldValue') return '(valeur calculée)';
    try {
        return court(JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && typeof (x as { toDate?: unknown }).toDate === 'function' ? (x as { toDate: () => Date }).toDate().toISOString() : x)));
    } catch { return '(valeur non lisible)'; }
}

const lirePath = (o: Record<string, unknown> | null, chemin: string): unknown => {
    if (!o) return undefined;
    if (chemin in o) return o[chemin];
    return chemin.split('.').reduce<unknown>((x, k) => (x && typeof x === 'object' ? (x as Record<string, unknown>)[k] : undefined), o);
};
const egal = (a: unknown, b: unknown) => JSON.stringify(valeurLisible(a)) === JSON.stringify(valeurLisible(b));

/**
 * Champs modifiés entre l'état d'avant et les données écrites. `partiel` (mise à jour, fusion, création) : seuls les
 * champs écrits ; sinon (remplacement complet) : aussi les champs disparus.
 */
export function ecartChamps(avant: Record<string, unknown> | null, data: Record<string, unknown>, partiel: boolean): Record<string, ChampModifie> {
    const cles = new Set(Object.keys(data));
    if (!partiel && avant) for (const k of Object.keys(avant)) cles.add(k);
    const out: Record<string, ChampModifie> = {};
    for (const k of cles) {
        if (TECHNIQUES.has(k)) continue;
        const a = lirePath(avant, k), b = k in data ? data[k] : undefined;
        if (egal(a, b)) continue;
        out[k] = { avant: valeurLisible(a), apres: valeurLisible(b) };
    }
    return out;
}
