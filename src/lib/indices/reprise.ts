/**
 * Reprise automatique des indices : réglée indice par indice (Facturation › Indices, fiche de l'indice).
 *
 * - `manuelle` : valeurs saisies ou importées ; la synchronisation n'y touche pas.
 * - `auto` : la synchronisation lit la source et enregistre les valeurs (contrôles, dates de publication). Une valeur
 *   corrigée à la main n'est plus remplacée par la source.
 * Les **indices calculés** (formule) ne sont jamais repris : leurs valeurs se calculent à partir d'autres indices.
 *
 * Sources : une série INSEE (idbank, tout indice de la banque de données macroéconomiques), ou une source du catalogue
 * (prix de marché lus sur des pages publiques). Module sans dépendance serveur (écran et synchronisation).
 */
import type { Index } from '@/lib/types';

export type CleCatalogue = 'PEG-CNR' | 'CEE-CLASSIQUE-EMMY' | 'CEE-PRECARITE-EMMY' | 'CEE-CLASSIQUE-C2E' | 'CEE-PRECARITE-C2E';

export type SourceReprise =
    | { type: 'insee'; idbank: string; /** Famille de la série (insee.fr) : rattachement au flux RSS des publications. */ idFamille?: string; titre?: string }
    | { type: 'catalogue'; cle: CleCatalogue };

export type RepriseIndice = { mode: 'auto' | 'manuelle'; source?: SourceReprise; /** Série arrêtée : gardée pour l'historique, sans alerte de retard. */ arretee?: boolean };

export const CATALOGUE: Record<CleCatalogue, { libelle: string; famille: 'statistique' | 'marche' }> = {
    'PEG-CNR': { libelle: 'PEG — cnr.fr (bloqué par le site : saisie ou import)', famille: 'marche' },
    'CEE-CLASSIQUE-EMMY': { libelle: 'CEE classique — EMMY (registre national)', famille: 'marche' },
    'CEE-PRECARITE-EMMY': { libelle: 'CEE précarité — EMMY (registre national)', famille: 'marche' },
    'CEE-CLASSIQUE-C2E': { libelle: 'CEE classique — C2EMARKET', famille: 'marche' },
    'CEE-PRECARITE-C2E': { libelle: 'CEE précarité — C2EMARKET', famille: 'marche' },
};

/**
 * Réglage des indices créés avant le paramétrage (registre historique, par code) : ils restent repris tant que leur
 * fiche n'est pas réglée. Le jeu de données INSEE sert au rattachement au flux RSS quand la famille n'est pas connue.
 */
export const REPRISE_HISTORIQUE: Record<string, RepriseIndice & { dataflow?: string }> = {
    'PEG': { mode: 'auto', source: { type: 'catalogue', cle: 'PEG-CNR' } },
    'ICHT-TS': { mode: 'auto', source: { type: 'insee', idbank: '001565183' }, dataflow: 'ICHT-2008' },
    'IC0-018Q': { mode: 'auto', source: { type: 'insee', idbank: '001766924' } },
    'BT40_2010': { mode: 'auto', source: { type: 'insee', idbank: '001710973' }, dataflow: 'INDEX-BT-TP-DIV-IM-2010' },
    'BT41_2010': { mode: 'auto', source: { type: 'insee', idbank: '001710974' }, dataflow: 'INDEX-BT-TP-DIV-IM-2010' },
    'EBI_2010': { mode: 'auto', source: { type: 'insee', idbank: '001652128' }, arretee: true },
    'EBI_2015': { mode: 'auto', source: { type: 'insee', idbank: '010534840' }, arretee: true },
    'EBI_2021': { mode: 'auto', source: { type: 'insee', idbank: '010764357' }, dataflow: 'IPPI-2021' },
    'TCH_2004': { mode: 'auto', source: { type: 'insee', idbank: '000867353' }, arretee: true },
    'TCH_2015': { mode: 'auto', source: { type: 'insee', idbank: '001763861' } },
    'CEE Classique - C2EMARKET': { mode: 'auto', source: { type: 'catalogue', cle: 'CEE-CLASSIQUE-C2E' } },
    'CEE Precarite - C2EMARKET': { mode: 'auto', source: { type: 'catalogue', cle: 'CEE-PRECARITE-C2E' } },
    'CEE Classique - EMMY': { mode: 'auto', source: { type: 'catalogue', cle: 'CEE-CLASSIQUE-EMMY' } },
    'CEE Precarite - EMMY': { mode: 'auto', source: { type: 'catalogue', cle: 'CEE-PRECARITE-EMMY' } },
};

export const IDBANK = /^\d{9}$/;

/** Réglage effectif d'un indice : le sien, sinon celui du registre historique, sinon manuel. Indice calculé : manuel. */
export function repriseDe(index: Pick<Index, 'code' | 'type'> & { reprise?: RepriseIndice }): RepriseIndice & { dataflow?: string; historique?: boolean } {
    if (index.type === 'calculated') return { mode: 'manuelle' };
    if (index.reprise) return index.reprise;
    const h = REPRISE_HISTORIQUE[index.code];
    return h ? { ...h, historique: true } : { mode: 'manuelle' };
}

/** Réglage à enregistrer, contrôlé ; message d'erreur sinon. */
export function controlerReprise(r: RepriseIndice, type?: Index['type']): RepriseIndice | string {
    if (r.mode === 'manuelle') return { mode: 'manuelle' };
    if (type === 'calculated') return 'Un indice calculé ne se reprend pas automatiquement : ses valeurs viennent de sa formule.';
    if (!r.source) return 'Source de la reprise automatique non choisie.';
    if (r.source.type === 'insee') {
        const idbank = r.source.idbank.trim();
        if (!IDBANK.test(idbank)) return 'Identifiant de série INSEE (idbank) : 9 chiffres.';
        return { mode: 'auto', source: { type: 'insee', idbank, ...(r.source.idFamille && { idFamille: r.source.idFamille }), ...(r.source.titre && { titre: r.source.titre }) }, ...(r.arretee && { arretee: true }) };
    }
    if (!(r.source.cle in CATALOGUE)) return 'Source inconnue.';
    return { mode: 'auto', source: { type: 'catalogue', cle: r.source.cle }, ...(r.arretee && { arretee: true }) };
}

export const libelleSource = (s?: SourceReprise) => (!s ? '' : s.type === 'insee' ? `INSEE ${s.idbank}${s.titre ? ` — ${s.titre}` : ''}` : CATALOGUE[s.cle].libelle);
