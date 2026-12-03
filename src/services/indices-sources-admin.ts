import 'server-only';
import { adminDb } from '@/lib/firebase-admin';
import { cnrPegFetcher } from '@/lib/indices/fetchers/cnr-peg';
import { createInseeFetcher } from '@/lib/indices/fetchers/insee';
import { createC2emarketFetcher } from '@/lib/indices/fetchers/cee-c2emarket';
import { createEmmyFetcher } from '@/lib/indices/fetchers/cee-emmy';
import { CATALOGUE, IDBANK, REPRISE_HISTORIQUE, repriseDe, type CleCatalogue, type RepriseIndice } from '@/lib/indices/reprise';
import type { IndexFetcher } from '@/lib/indices/types';
import type { Index } from '@/lib/types';

/**
 * Sources des indices repris automatiquement : construction des lecteurs à partir du réglage de chaque indice
 * (lib/indices/reprise), et fiche d'une série INSEE pour la tester avant de l'enregistrer.
 */

const LECTEURS: Record<CleCatalogue, (code: string) => IndexFetcher> = {
    'PEG-CNR': code => ({ ...cnrPegFetcher, code }),
    'CEE-CLASSIQUE-EMMY': code => createEmmyFetcher(code, false),
    'CEE-PRECARITE-EMMY': code => createEmmyFetcher(code, true),
    'CEE-CLASSIQUE-C2E': code => createC2emarketFetcher(code, 1),
    'CEE-PRECARITE-C2E': code => createC2emarketFetcher(code, 2),
};

/** Lecteur d'un indice repris automatiquement ; null : saisie manuelle, indice calculé ou inactif. */
export function lecteurPour(index: Pick<Index, 'code' | 'type' | 'active'> & { reprise?: RepriseIndice }): IndexFetcher | null {
    if (index.type === 'calculated' || index.active === false) return null;
    const r = repriseDe(index);
    if (r.mode !== 'auto' || !r.source) return null;
    if (r.source.type === 'insee') {
        // Jeu de données du registre historique gardé pour la même série (rattachement RSS si la famille n'est pas connue).
        const h = REPRISE_HISTORIQUE[index.code];
        const dataflow = r.dataflow ?? (h?.source?.type === 'insee' && h.source.idbank === r.source.idbank ? h.dataflow : undefined);
        return createInseeFetcher(index.code, r.source.idbank, { ...(r.arretee && { arretee: true }), ...(r.source.idFamille && { idFamille: r.source.idFamille }), ...(dataflow && { dataflow }) });
    }
    const f = LECTEURS[r.source.cle](index.code);
    return { ...f, famille: CATALOGUE[r.source.cle].famille, ...(r.arretee && { arretee: true }) };
}

/** Lecteurs de tous les indices repris automatiquement (paramétrage). */
export async function lecteursParametres(): Promise<IndexFetcher[]> {
    const snap = await adminDb.collection('indices').get();
    return snap.docs.map(d => lecteurPour(d.data() as Index)).filter((f): f is IndexFetcher => !!f);
}

export type FicheSerieInsee = {
    idbank: string;
    titre: string;
    idFamille?: string;
    famille?: string;
    frequence?: string;
    miseAJour?: string;
    diffusion?: string;
    arretee: boolean;
    /** Série qui prend la suite (série arrêtée). */
    suite?: { idbank: string; titre: string; commentaire?: string };
    derniere?: { period: string; value: number; publieLe?: string; dateJO?: string };
};

/**
 * Fiche d'une série INSEE : titre, famille (rattachement au flux RSS), dernière mise à jour, série arrêtée et série qui
 * prend la suite (fiche de la série sur insee.fr), dernière valeur (API SDMX). Erreur explicite si la série est inconnue.
 */
export async function ficheSerieInsee(idbank: string): Promise<FicheSerieInsee> {
    const id = idbank.trim();
    if (!IDBANK.test(id)) throw new Error('Identifiant de série INSEE (idbank) : 9 chiffres.');
    const r = await fetch(`https://www.insee.fr/fr/statistiques/serie/ajax/${id}`, { headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error(r.status === 404 || r.status === 400 ? `Série INSEE ${id} inconnue.` : `insee.fr : ${r.status}`);
    const s = ((await r.json()) as { series?: Record<string, unknown>[] }).series?.[0];
    if (!s) throw new Error(`Série INSEE ${id} inconnue.`);
    const titre = String(s.titreFR ?? s.titre ?? '');
    const suiteBrute = (s.raccordementSerieNouvelle as { idBank?: string; titre?: string; commentaire?: string }[] | undefined)?.[0];
    const idFamille = s.idFamille ? String(s.idFamille) : undefined;
    const fiche: FicheSerieInsee = {
        idbank: id, titre, ...(idFamille && { idFamille }), ...(s.titreFamille ? { famille: String(s.titreFamille) } : {}),
        ...(s.frequence ? { frequence: String(s.frequence) } : {}), ...(s.lastUpdate ? { miseAJour: String(s.lastUpdate).slice(0, 10) } : {}),
        ...(s.dateDiffusion ? { diffusion: String(s.dateDiffusion) } : {}),
        arretee: /s[ée]ries? arr[êe]t[ée]e/i.test(`${titre} ${s.avertissement ?? ''}`),
        ...(suiteBrute?.idBank && { suite: { idbank: suiteBrute.idBank, titre: suiteBrute.titre ?? '', ...(suiteBrute.commentaire && { commentaire: suiteBrute.commentaire }) } }),
    };
    const valeurs = await createInseeFetcher('TEST', id, idFamille ? { idFamille } : {}).fetch().catch(() => []);
    const v = valeurs[0];
    if (v) fiche.derniere = { period: v.period, value: v.value, ...(v.publieLe && { publieLe: v.publieLe }), ...(v.dateJO && { dateJO: v.dateJO }) };
    return fiche;
}
