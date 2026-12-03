// Synchronisation des indices (émulateur, sources simulées) : nouvelles valeurs, révisions, rejets, source en échec,
// retard, essai sans écriture, journal : npm run test:billing
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '../src/lib/firebase-admin';
import { dernieresSyncs, synchroniserIndices } from '../src/services/index-sync';
import type { IndexFetcher } from '../src/lib/indices/types';

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('À lancer via « npm run test:billing » (émulateur requis).');

const J = '2026-11-11';
const src = (code: string, valeurs: [string, number][], extra: Partial<IndexFetcher> = {}): IndexFetcher => ({ code, fetch: async () => valeurs.map(([period, value]) => ({ period, value, source: 'Source test' })), ...extra });
const valeursDe = async (code: string) => {
    const i = (await adminDb.collection('indices').where('code', '==', code).get()).docs[0];
    if (!i) return null;
    return Object.fromEntries((await adminDb.collection('indexValues').where('indexId', '==', i.id).get()).docs.map(d => [d.get('period'), d.get('value')]).sort());
};

test('premier passage : indice créé, valeurs enregistrées ; essai (dryRun) : rien n\'est écrit', async () => {
    const sources = [src('SYN-A', [['2026-08', 100], ['2026-09', 101.5]])];
    const essai = await synchroniserIndices({ fetchers: sources, dryRun: true, aujourdhui: J });
    assert.deepEqual([essai.dryRun, essai.nouvelles, essai.id, await valeursDe('SYN-A')], [true, 2, undefined, null]);
    const r = await synchroniserIndices({ fetchers: sources, aujourdhui: J, declencheur: 'planifie' });
    assert.deepEqual([r.nouvelles, r.modifiees, r.erreurs, r.sources[0].statut, r.sources[0].dernierePeriode, r.sources[0].retardMois], [2, 0, 0, 'ok', '2026-09', 0]);
    assert.deepEqual(await valeursDe('SYN-A'), { '2026-08': 100, '2026-09': 101.5 });
    const indice = (await adminDb.collection('indices').where('code', '==', 'SYN-A').get()).docs[0];
    assert.deepEqual([indice.get('active'), indice.get('label')], [true, 'Indice SYN-A (Auto)']);
    // Même passage une seconde fois : rien de nouveau, pas de doublon.
    const encore = await synchroniserIndices({ fetchers: sources, aujourdhui: J });
    assert.deepEqual([encore.nouvelles, encore.modifiees, Object.keys((await valeursDe('SYN-A'))!).length], [0, 0, 2]);
});

test('révision acceptée, valeur aberrante rejetée, source en échec ou vide : les autres continuent ; journal', async () => {
    const r = await synchroniserIndices({ aujourdhui: J, declencheur: 'planifie', delaiMs: 300, fetchers: [
        src('SYN-A', [['2026-09', 101.8], ['2026-10', 250], ['2026-11', 102.4]]),                        // révision de septembre, octobre aberrant
        { code: 'SYN-KO', fetch: async () => { throw new Error('Forbidden'); } },
        { code: 'SYN-LENT', fetch: () => new Promise(() => undefined) },
        src('SYN-VIDE', []),
        src('SYN-M', [['2026-09', 8.8], ['2026-10', 12.1]], { famille: 'marche' }),                      // +37,5 % : admis pour un prix de marché
    ] });
    const par = Object.fromEntries(r.sources.map(s => [s.code, s]));
    assert.deepEqual([par['SYN-A'].statut, par['SYN-A'].nouvelles, par['SYN-A'].modifiees, par['SYN-A'].rejetees.map(x => x.period)], ['alerte', 1, [{ period: '2026-09', avant: 101.5, apres: 101.8 }], ['2026-10']]);
    assert.match(par['SYN-A'].rejetees[0].motif, /variation de 145,6 % par rapport à 2026-09/);
    assert.deepEqual(await valeursDe('SYN-A'), { '2026-08': 100, '2026-09': 101.8, '2026-11': 102.4 });
    assert.deepEqual([par['SYN-KO'].statut, par['SYN-KO'].erreur, par['SYN-LENT'].statut, par['SYN-VIDE'].statut], ['erreur', 'Forbidden', 'erreur', 'erreur']);
    assert.match(String(par['SYN-LENT'].erreur), /sans réponse/);
    assert.match(String(par['SYN-VIDE'].erreur), /aucune valeur/);
    assert.deepEqual([par['SYN-M'].statut, par['SYN-M'].nouvelles, await valeursDe('SYN-M')], ['ok', 2, { '2026-09': 8.8, '2026-10': 12.1 }]);
    assert.deepEqual([r.nouvelles, r.modifiees, r.rejetees, r.erreurs], [3, 1, 1, 3]);
    // Journal : le dernier passage est relu tel quel.
    const [dernier] = await dernieresSyncs(1);
    assert.deepEqual([dernier.id, dernier.declencheur, dernier.erreurs, dernier.sources.length], [r.id, 'planifie', 3, 5]);
});

test('retard : indice dont la dernière valeur est trop ancienne signalé ; série arrêtée : pas d\'alerte', async () => {
    const r = await synchroniserIndices({ aujourdhui: J, fetchers: [
        src('SYN-RETARD', [['2025-11', 100], ['2025-12', 100.4], ['2026-01', 100.9]]),
        src('SYN-ARRET', [['2017-08', 105], ['2017-09', 106.2]], { arretee: true }),
    ] });
    const par = Object.fromEntries(r.sources.map(s => [s.code, s]));
    // Mensuel, dernière valeur janvier 2026 : attendue février, tolérance 4 mois → 5 mois de retard en novembre.
    assert.deepEqual([par['SYN-RETARD'].statut, par['SYN-RETARD'].retardMois, par['SYN-ARRET'].statut, par['SYN-ARRET'].retardMois, r.retards], ['alerte', 5, 'ok', null, 1]);
});

test('date de publication : source si elle la donne, sinon jour de première lecture ; historique sans date ; révision datée', async () => {
    const INSEE = (valeurs: [string, number, boolean][], publiee?: string): IndexFetcher => ({ code: 'SYN-PUB', fetch: async () => valeurs.map(([period, value, provisoire]) => ({ period, value, source: 'INSEE test', provisoire, ...(publiee && { publishedAt: publiee }) })) });
    const lire = async (code: string) => {
        const i = (await adminDb.collection('indices').where('code', '==', code).get()).docs[0];
        return Object.fromEntries((await adminDb.collection('indexValues').where('indexId', '==', i.id).get()).docs.map(d => [d.get('period'), d.data()]));
    };
    // Premier passage : reprise de deux mois ; seul le plus récent a sa date (celle de la mise à jour de la série).
    await synchroniserIndices({ aujourdhui: '2026-11-11', fetchers: [INSEE([['2026-08', 120, false], ['2026-09', 121, true]], '2026-11-04'), src('SYN-CEE', [['2026-10', 8.1]], { famille: 'marche' })] });
    let v = await lire('SYN-PUB');
    assert.deepEqual([v['2026-09'].publicationDate, v['2026-09'].publicationOrigine, v['2026-09'].provisoire, v['2026-09'].premiereLecture], ['2026-11-04', 'source', true, '2026-11-11']);
    assert.deepEqual([v['2026-08'].publicationDate, v['2026-08'].premiereLecture], [undefined, '2026-11-11']);
    // Source sans date (CEE) : le jour de la première lecture.
    assert.deepEqual([(await lire('SYN-CEE'))['2026-10'].publicationDate, (await lire('SYN-CEE'))['2026-10'].publicationOrigine], ['2026-11-11', 'detection']);
    // Passage suivant : octobre paraît, septembre est révisé (définitif) ; sa date de publication d'origine est gardée.
    await synchroniserIndices({ aujourdhui: '2026-12-02', fetchers: [INSEE([['2026-08', 120, false], ['2026-09', 121.4, false], ['2026-10', 122, true]], '2026-12-02')] });
    v = await lire('SYN-PUB');
    assert.deepEqual([v['2026-10'].publicationDate, v['2026-10'].provisoire], ['2026-12-02', true]);
    assert.deepEqual([v['2026-09'].value, v['2026-09'].publicationDate, v['2026-09'].dateRevision, v['2026-09'].provisoire], [121.4, '2026-11-04', '2026-12-02', false]);
});

test('dates INSEE : flux RSS (date et heure) pour la dernière valeur, Journal officiel pour les autres ; valeurs existantes complétées, date saisie gardée', async () => {
    const lire = async (code: string) => {
        const i = (await adminDb.collection('indices').where('code', '==', code).get()).docs[0];
        return Object.fromEntries((await adminDb.collection('indexValues').where('indexId', '==', i.id).get()).docs.map(d => [d.get('period'), d.data()]));
    };
    // Valeurs déjà enregistrées : juillet sans date, août avec une date saisie à la main.
    const idx = await adminDb.collection('indices').add({ code: 'SYN-RSS', label: 'RSS', unit: '', active: true });
    await adminDb.collection('indexValues').add({ indexId: idx.id, period: '2026-07', value: 130 });
    await adminDb.collection('indexValues').add({ indexId: idx.id, period: '2026-08', value: 131, publicationDate: '2026-10-14' });
    const insee: IndexFetcher = { code: 'SYN-RSS', fetch: async () => [
        { period: '2026-07', value: 130, source: 'INSEE', publishedAt: '2026-11-13', origineDate: 'rss', publieLe: '2026-11-13T11:00:00.000Z', dateJO: '2026-09-16' },
        { period: '2026-08', value: 131, source: 'INSEE', publishedAt: '2026-11-13', origineDate: 'rss', publieLe: '2026-11-13T11:00:00.000Z', dateJO: '2026-10-16' },
        { period: '2026-09', value: 132, source: 'INSEE', publishedAt: '2026-11-13', origineDate: 'rss', publieLe: '2026-11-13T11:00:00.000Z', dateJO: '2026-11-15' },
    ] };
    const r = await synchroniserIndices({ aujourdhui: '2026-12-03', fetchers: [insee] });
    const v = await lire('SYN-RSS');
    assert.deepEqual([v['2026-09'].publicationDate, v['2026-09'].publicationOrigine, v['2026-09'].publieLe, v['2026-09'].dateJO], ['2026-11-13', 'rss', '2026-11-13T11:00:00.000Z', '2026-11-15']);
    assert.deepEqual([v['2026-07'].publicationDate, v['2026-07'].publicationOrigine, v['2026-07'].dateJO], ['2026-09-16', 'jo', '2026-09-16']);
    assert.deepEqual([v['2026-08'].publicationDate, v['2026-08'].publicationOrigine, v['2026-08'].dateJO], ['2026-10-14', undefined, '2026-10-16']);
    assert.deepEqual([r.sources[0].nouvelles, r.sources[0].datesCompletees], [1, 2]);
    // Passage suivant : rien à compléter.
    assert.equal((await synchroniserIndices({ aujourdhui: '2026-12-04', fetchers: [insee] })).sources[0].datesCompletees, undefined);
});

import { lecteursParametres } from '../src/services/indices-sources-admin';

test('paramétrage : seuls les indices en reprise automatique sont lus, jamais les indices calculés ; valeur corrigée à la main protégée', async () => {
    const ajout = (d: Record<string, unknown>) => adminDb.collection('indices').add({ label: String(d.code), active: true, ...d });
    await ajout({ code: 'PAR-AUTO', type: 'standard', reprise: { mode: 'auto', source: { type: 'insee', idbank: '001710973', idFamille: '103173847' } } });
    await ajout({ code: 'PAR-CEE', type: 'standard', reprise: { mode: 'auto', source: { type: 'catalogue', cle: 'CEE-CLASSIQUE-EMMY' } } });
    await ajout({ code: 'PAR-MAN', type: 'standard', reprise: { mode: 'manuelle' } });
    await ajout({ code: 'PAR-CALC', type: 'calculated', formula: 'PAR-AUTO * 2', reprise: { mode: 'auto', source: { type: 'insee', idbank: '001710973' } } });
    await ajout({ code: 'PAR-INACTIF', type: 'standard', active: false, reprise: { mode: 'auto', source: { type: 'insee', idbank: '001710973' } } });
    await ajout({ code: 'PAR-LIBRE', type: 'standard' });
    const lus = (await lecteursParametres()).filter(f => f.code.startsWith('PAR-'));
    assert.deepEqual(lus.map(f => [f.code, f.famille ?? null]).sort(), [['PAR-AUTO', 'statistique'], ['PAR-CEE', 'marche']]);

    // Valeur corrigée à la main : la source donne autre chose, la valeur est gardée et l'écart signalé.
    const r1 = await synchroniserIndices({ aujourdhui: J, fetchers: [src('SYN-CORR', [['2026-09', 110], ['2026-10', 111]])] });
    assert.equal(r1.nouvelles, 2);
    const id = (await adminDb.collection('indices').where('code', '==', 'SYN-CORR').get()).docs[0].id;
    const sept = (await adminDb.collection('indexValues').where('indexId', '==', id).where('period', '==', '2026-09').get()).docs[0];
    await sept.ref.update({ value: 110.4, manuelle: true });
    const r2 = await synchroniserIndices({ aujourdhui: J, fetchers: [src('SYN-CORR', [['2026-09', 110], ['2026-10', 111.2]])] });
    assert.deepEqual([r2.modifiees, r2.sources[0].protegees], [1, [{ period: '2026-09', saisie: 110.4, source: 110 }]]);
    assert.deepEqual(await valeursDe('SYN-CORR'), { '2026-09': 110.4, '2026-10': 111.2 });
});
