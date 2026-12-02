/**
 * Analytique (logique pure) : un code par niveau, sans répéter société, agence ni secteur : client (« CLI00012 »),
 * contrat (« CTN00034 »), prestation = activité du contrat (« CTN00034-P2 », commune à tous les sites) et, en option
 * sur le contrat, site sous la prestation (« CTN00034-P2-S045 »). Travaux : l'affaire (« AFF… ») tient la place du
 * contrat.
 *
 * - Code **Zenergya** : construit à partir des numéros (client, contrat, site) et du code de l'activité, donc stable.
 * - Code **externe** (outil comptable, ex. eOTP SAP) saisi à n'importe quel niveau : il remplace le code Zenergya de ce
 *   niveau seul (pas d'héritage).
 * - Chaque ligne de facture, d'avoir, de commande ou d'heures garde les codes de ses niveaux et les axes (société,
 *   agence, secteur, client, contrat, activité, site) : ventes et achats se totalisent par code ou par axe, et
 *   l'historique ne bouge pas.
 */

/** Segment d'un code : majuscules, sans accent ni séparateur (« CLI-00012 » → « CLI00012 », « Lyon Nord » → « LYONNORD »). */
export const segment = (v: unknown): string => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Code court d'un référentiel (agence, secteur) : 2 à 8 lettres ou chiffres. */
export function controleCodeCourt(code: string): string | null {
    const c = segment(code);
    if (c !== code.trim().toUpperCase()) return 'Lettres et chiffres seulement, sans espace ni accent.';
    return c.length >= 2 && c.length <= 8 ? null : 'De 2 à 8 caractères.';
}
/** Proposition de code court à partir d'un nom (« Lyon Nord » → « LN », « Lyon » → « LYO »). */
export function proposerCodeCourt(nom: string): string {
    const mots = nom.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
    if (mots.length >= 2) return mots.map(m => (/^\d/.test(m) ? m : m[0])).join('').slice(0, 8);
    return (mots[0] ?? '').slice(0, 3);
}

export type NiveauAnalytique = 'client' | 'contrat' | 'prestation' | 'site';
export const LIBELLE_NIVEAU: Record<NiveauAnalytique, string> = { client: 'client', contrat: 'contrat', prestation: 'prestation', site: 'site' };

/** Code Zenergya d'un client ou d'un contrat : son numéro sans séparateur (« CLI-00012 » → « CLI00012 ») ; null sans numéro. */
export const codeGenere = (numero: unknown): string | null => segment(numero) || null;
/** Code Zenergya d'une prestation (activité du contrat) : « CTN00034-P2 ». */
export const codePrestation = (numeroContrat: unknown, codeActivite: unknown): string | null =>
    segment(numeroContrat) && segment(codeActivite) ? `${segment(numeroContrat)}-${segment(codeActivite)}` : null;
/** Code Zenergya d'un site sous sa prestation : « CTN00034-P2-S045 » (SIT-00045). */
export function codeSite(codePrestationZenergya: string | null, numeroSite: unknown): string | null {
    const n = Number(String(numeroSite ?? '').replace(/\D/g, ''));
    return codePrestationZenergya && n > 0 ? `${codePrestationZenergya}-S${String(n).padStart(3, '0')}` : null;
}

/** Ce qui est enregistré à un niveau : code externe saisi (le code Zenergya vient du numéro de l'élément). */
export type AnalytiqueNiveau = { analyticExternal?: string | null };

export type OrigineAnalytique = 'externe' | 'genere' | 'aucun';
export type AnalytiqueEffective = {
    /** Code effectif : externe s'il existe, sinon Zenergya. */
    code: string | null;
    origine: OrigineAnalytique;
    /** Code Zenergya (construit à partir des numéros). */
    genere: string | null;
    externe: string | null;
    /** Ce qui manque quand aucun code n'est possible. */
    manque: string[];
};

/** Code effectif d'un niveau : externe propre, sinon le code Zenergya ; `manque` décrit ce qui fait défaut. */
export function analytiqueEffective(propre: AnalytiqueNiveau, genere: string | null, manque: string): AnalytiqueEffective {
    const externe = propre.analyticExternal?.trim() || null;
    return { code: externe ?? genere, origine: externe ? 'externe' : genere ? 'genere' : 'aucun', genere, externe, manque: externe || genere ? [] : [manque] };
}

/** Codes d'une ligne, niveau par niveau (le site seulement si le contrat le demande). */
export type CodesAnalytiques = { client?: string; contrat?: string; affaire?: string; prestation?: string; site?: string };
export const NIVEAUX_LIGNE: (keyof CodesAnalytiques)[] = ['client', 'contrat', 'affaire', 'prestation', 'site'];
export const LIBELLE_CODE: Record<keyof CodesAnalytiques, string> = { client: 'Client', contrat: 'Contrat', affaire: 'Affaire', prestation: 'Prestation', site: 'Site' };

/** Analytique figée sur une ligne de facture, d'avoir ou de commande. */
export type AnalytiqueLigne = {
    /** Code du niveau le plus fin de la ligne (prestation, sinon contrat ou affaire, sinon client). */
    code: string;
    /** Codes effectifs de chaque niveau de la ligne (absent sur les lignes antérieures). */
    codes?: CodesAnalytiques;
    /** Niveau le plus fin : code Zenergya et code externe, quand ils existent. */
    genere?: string;
    externe?: string;
    /** Axes : codes du référentiel (et identifiants, les codes pouvant être renommés). */
    axes: {
        societe?: string; agence?: string; secteur?: string; client?: string; contrat?: string; activite?: string;
        /** Travaux : affaire (à la place du contrat) et, si l'affaire dépend d'un contrat, ce contrat. */
        affaire?: string; contratLie?: string;
        companyId?: string; agencyId?: string; sectorId?: string; clientId?: string; contractId?: string; siteId?: string; projectId?: string;
    };
};

export const LIBELLE_ORIGINE: Record<OrigineAnalytique, string> = { externe: 'code externe', genere: 'code Zenergya', aucun: 'non affecté' };

/** Codes d'une ligne, lisibles : « CLI00012 · CTN00034 · PRS00187 ». */
export const codesEnClair = (a?: Pick<AnalytiqueLigne, 'code' | 'codes'> | null): string =>
    !a ? '' : a.codes ? NIVEAUX_LIGNE.map(n => a.codes![n]).filter(Boolean).join(' · ') : a.code;

/** Contrôle d'un code externe saisi : libre, mais court et sans retour à la ligne. */
export function controleCodeExterne(v: string): string | null {
    const t = v.trim();
    if (t.length > 60) return '60 caractères au plus.';
    return /[\n\r\t]/.test(t) ? 'Sans retour à la ligne ni tabulation.' : null;
}

// --- Suivi : totaux par axe ---

export type LigneSuivi = { analytique?: AnalytiqueLigne | null; montant: number; site?: string };
export const AXES_SUIVI = ['societe', 'agence', 'secteur', 'client', 'contrat', 'activite', 'site'] as const;
export type AxeSuivi = typeof AXES_SUIVI[number];
export const LIBELLE_AXE: Record<AxeSuivi, string> = { societe: 'Société', agence: 'Agence', secteur: 'Secteur', client: 'Client', contrat: 'Contrat ou affaire', activite: 'Activité', site: 'Site' };
export const NON_AFFECTE = '(non affecté)';

/** Totaux des lignes regroupées jusqu'à l'axe choisi (société › agence › … › axe), triés. */
export function totauxParAxe(lignes: LigneSuivi[], jusqua: AxeSuivi): { cle: string; axes: Partial<Record<AxeSuivi, string>>; code: string; montant: number; lignes: number }[] {
    const niveaux = AXES_SUIVI.slice(0, AXES_SUIVI.indexOf(jusqua) + 1);
    const out = new Map<string, { cle: string; axes: Partial<Record<AxeSuivi, string>>; code: string; montant: number; lignes: number }>();
    for (const l of lignes) {
        const a = l.analytique;
        // Travaux : l'affaire tient la place du contrat.
        const axe = (n: AxeSuivi) => (n === 'site' ? l.site : n === 'contrat' ? a?.axes.contrat || a?.axes.affaire : a?.axes[n]) || NON_AFFECTE;
        const axes = Object.fromEntries(niveaux.map(n => [n, axe(n)])) as Partial<Record<AxeSuivi, string>>;
        const cle = niveaux.map(n => axes[n]).join(' › ');
        // Code du regroupement : celui du niveau le plus fin atteint (client, contrat ou affaire), sinon l'axe lui-même.
        const code = !a ? NON_AFFECTE : niveaux.includes('contrat') ? (a.codes?.contrat ?? a.codes?.affaire ?? axe('contrat')) : niveaux.includes('client') ? (a.codes?.client ?? axe('client')) : axe(jusqua === 'site' ? 'activite' : jusqua);
        if (!out.has(cle)) out.set(cle, { cle, axes, code, montant: 0, lignes: 0 });
        const t = out.get(cle)!;
        t.montant = Math.round((t.montant + l.montant) * 100) / 100;
        t.lignes++;
    }
    return [...out.values()].sort((x, y) => x.cle.localeCompare(y.cle, 'fr'));
}
