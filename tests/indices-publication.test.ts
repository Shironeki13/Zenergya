import test from 'node:test';
import assert from 'node:assert/strict';
import { datePublication, estProvisoire } from '../src/lib/indices/publication';

test('date de publication : celle de la source pour la valeur la plus récente, sinon le jour de lecture ; historique : inconnue', () => {
    assert.deepEqual(datePublication('2026-09', '2026-09', '2026-11-13', '2026-11-27'), { publicationDate: '2026-11-13', origine: 'source' });
    assert.deepEqual(datePublication('2026-09', '2026-09', '2026-11-13T08:45:00', '2026-11-27'), { publicationDate: '2026-11-13', origine: 'source' });
    // Source sans date (CEE, PEG) ou date illisible / future : le jour où la synchronisation voit la valeur.
    assert.deepEqual(datePublication('2026-10', '2026-10', undefined, '2026-11-27'), { publicationDate: '2026-11-27', origine: 'detection' });
    assert.deepEqual(datePublication('2026-10', '2026-10', 'hier', '2026-11-27'), { publicationDate: '2026-11-27', origine: 'detection' });
    assert.deepEqual(datePublication('2026-10', '2026-10', '2026-12-01', '2026-11-27'), { publicationDate: '2026-11-27', origine: 'detection' });
    // Reprise d'historique : les périodes plus anciennes n'ont pas de date connue.
    assert.equal(datePublication('2026-08', '2026-09', '2026-11-13', '2026-11-27'), null);
});

test('statut INSEE : définitive ou provisoire', () => {
    assert.equal(estProvisoire('DEF'), false);
    assert.equal(estProvisoire('def'), false);
    assert.equal(estProvisoire('P'), true);
    assert.equal(estProvisoire('SD'), true);
    assert.equal(estProvisoire(undefined), false);
});

test('lecture INSEE : date de mise à jour de la série et statut de chaque valeur (réponse SDMX type)', async () => {
    const { createInseeFetcher } = await import('../src/lib/indices/fetchers/insee');
    const xml = `<?xml version='1.0'?><message:StructureSpecificData xmlns:message="m"><message:DataSet><Series IDBANK="001565183" FREQ="M" LAST_UPDATE="2026-09-15"><Obs TIME_PERIOD="2026-06" OBS_VALUE="148.5" OBS_STATUS="A" OBS_QUAL="P" OBS_TYPE="A"/><Obs TIME_PERIOD="2026-05" OBS_VALUE="148.3" OBS_STATUS="A" OBS_QUAL="DEF" OBS_TYPE="A"/></Series></message:DataSet></message:StructureSpecificData>`;
    const avant = globalThis.fetch;
    let url = '';
    globalThis.fetch = (async (u: string) => { url = u; return new Response(xml, { status: 200 }); }) as typeof fetch;
    try {
        const r = await createInseeFetcher('ICHT-TS', '001565183').fetch();
        assert.doesNotMatch(url, /detail=dataonly/);
        assert.deepEqual(r.map(x => [x.period, x.value, x.publishedAt, x.provisoire]), [['2026-06', 148.5, '2026-09-15', true], ['2026-05', 148.3, '2026-09-15', false]]);
    } finally { globalThis.fetch = avant; }
});

import { jourParisDe, lireRssInsee } from '../src/lib/indices/fetchers/insee-rss';

test('flux RSS INSEE : date de publication par jeu de données ; jour de Paris ; dates du flux et du Journal officiel', () => {
    const xml = `<rss version="2.0"><channel><title>Séries</title><pubDate>Thu, 03 Dec 2026 11:04:41 GMT</pubDate>
        <item><title>[INDEX-BT-TP-DIV-IM-2010] Index bâtiment</title><link>https://www.insee.fr/fr/statistiques/series/103173847</link><pubDate>Fri, 13 Nov 2026 11:00:00 GMT</pubDate></item>
        <item><title>[INDEX-BT-TP-DIV-IM-2010] Index bâtiment</title><pubDate>Fri, 13 Oct 2026 11:00:00 GMT</pubDate></item>
        <item><title>[IPPI-2021] Indices de prix de production</title><pubDate>Thu, 26 Nov 2026 23:30:00 GMT</pubDate></item>
        <item><title>Sans identifiant</title><pubDate>Thu, 26 Nov 2026 07:45:00 GMT</pubDate></item></channel></rss>`;
    const m = lireRssInsee(xml);
    // Indexé par jeu de données et par famille de séries (lien de l'entrée), ce qui rattache une série par son idFamille.
    assert.deepEqual([...m], [['INDEX-BT-TP-DIV-IM-2010', '2026-11-13T11:00:00.000Z'], ['103173847', '2026-11-13T11:00:00.000Z'], ['IPPI-2021', '2026-11-26T23:30:00.000Z']]);
    assert.equal(jourParisDe(m.get('IPPI-2021')!), '2026-11-27');
    // Dernière valeur : date du flux RSS (avec l'heure) ; valeurs plus anciennes : date du Journal officiel.
    assert.deepEqual(datePublication('2026-09', '2026-09', '2026-11-13', '2026-12-03', { origine: 'rss', publieLe: '2026-11-13T11:00:00.000Z', dateJO: '2026-11-15' }),
        { publicationDate: '2026-11-13', origine: 'rss', publieLe: '2026-11-13T11:00:00.000Z' });
    assert.deepEqual(datePublication('2026-08', '2026-09', '2026-11-13', '2026-12-03', { dateJO: '2026-10-16' }), { publicationDate: '2026-10-16', origine: 'jo' });
    assert.equal(datePublication('2026-08', '2026-09', '2026-11-13', '2026-12-03', { dateJO: '2027-01-01' }), null);
});

import { controlerReprise, repriseDe } from '../src/lib/indices/reprise';

test('reprise des indices : réglage propre, registre historique, indice calculé jamais repris, contrôle', () => {
    assert.deepEqual(repriseDe({ code: 'BT40_2010', type: 'standard' }), { mode: 'auto', source: { type: 'insee', idbank: '001710973' }, dataflow: 'INDEX-BT-TP-DIV-IM-2010', historique: true });
    assert.deepEqual(repriseDe({ code: 'BT40_2010', type: 'standard', reprise: { mode: 'manuelle' } }), { mode: 'manuelle' });
    assert.deepEqual(repriseDe({ code: 'INCONNU', type: 'standard' }), { mode: 'manuelle' });
    assert.deepEqual(repriseDe({ code: 'BT40_2010', type: 'calculated', reprise: { mode: 'auto', source: { type: 'insee', idbank: '001710973' } } }), { mode: 'manuelle' });
    assert.equal(typeof controlerReprise({ mode: 'auto', source: { type: 'insee', idbank: '1234' } }), 'string');
    assert.equal(typeof controlerReprise({ mode: 'auto' }), 'string');
    assert.match(controlerReprise({ mode: 'auto', source: { type: 'catalogue', cle: 'PEG-CNR' } }, 'calculated') as string, /calculé/);
    assert.deepEqual(controlerReprise({ mode: 'auto', source: { type: 'insee', idbank: ' 001710973 ', idFamille: '103173847', titre: 'BT40' }, arretee: false }),
        { mode: 'auto', source: { type: 'insee', idbank: '001710973', idFamille: '103173847', titre: 'BT40' } });
    assert.deepEqual(controlerReprise({ mode: 'manuelle', source: { type: 'catalogue', cle: 'PEG-CNR' }, arretee: true }), { mode: 'manuelle' });
});
