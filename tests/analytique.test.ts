// Analytique : codes courts par niveau, code externe, totaux par axe : npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analytiqueEffective, codeGenere, codesEnClair, controleCodeCourt, proposerCodeCourt, segment, totauxParAxe, type AnalytiqueLigne } from '../src/lib/analytique';

test('segments et codes courts', () => {
    assert.deepEqual([segment('CLI-00012'), segment('Lyon Nord'), segment('é à ç'), segment(null)], ['CLI00012', 'LYONNORD', 'EAC', '']);
    assert.deepEqual([proposerCodeCourt('Lyon'), proposerCodeCourt('Lyon Nord'), proposerCodeCourt('Paris 11e-12e'), proposerCodeCourt('Île-de-France Est')], ['LYO', 'LN', 'P11E12E', 'IDFE']);
    assert.deepEqual([controleCodeCourt('LYO'), controleCodeCourt('L'), controleCodeCourt('LY O')], [null, 'De 2 à 8 caractères.', 'Lettres et chiffres seulement, sans espace ni accent.']);
});

test('code par niveau : numéro Zenergya sans séparateur, ou code externe propre au niveau ; rien : ce qui manque', () => {
    assert.deepEqual([codeGenere('CLI-00012'), codeGenere('CTN-00034'), codeGenere('PRS-00187'), codeGenere(''), codeGenere(undefined)], ['CLI00012', 'CTN00034', 'PRS00187', null, null]);
    const client = analytiqueEffective({}, 'CLI-00012', 'numéro du client');
    assert.deepEqual([client.code, client.origine, client.genere, client.externe, client.manque], ['CLI00012', 'genere', 'CLI00012', null, []]);
    const ext = analytiqueEffective({ analyticExternal: ' 68W2/V080912-1-001 ' }, 'PRS-00187', 'numéro');
    assert.deepEqual([ext.code, ext.origine, ext.genere], ['68W2/V080912-1-001', 'externe', 'PRS00187']);
    const vide = analytiqueEffective({}, null, 'numéro de la prestation');
    assert.deepEqual([vide.code, vide.origine, vide.manque], [null, 'aucun', ['numéro de la prestation']]);
    assert.equal(codesEnClair({ code: 'PRS00187', codes: { client: 'CLI00012', contrat: 'CTN00034', prestation: 'PRS00187', site: 'SIT00045' } }), 'CLI00012 · CTN00034 · PRS00187 · SIT00045');
    assert.equal(codesEnClair({ code: 'ANCIEN-CODE' }), 'ANCIEN-CODE');
});

test('suivi : totaux par axe, code du niveau atteint, lignes sans analytique regroupées en « non affecté »', () => {
    const a = (contrat: string, activite: string, prestation: string): AnalytiqueLigne => ({ code: prestation, codes: { client: 'CLI00012', contrat, prestation }, axes: { societe: 'ZEN', agence: 'LYO', secteur: 'LN', client: 'CLI00012', contrat, activite } });
    const lignes = [
        { analytique: a('CTN00034', 'P2', 'PRS00001'), montant: 1000, site: 'A' }, { analytique: a('CTN00034', 'P2', 'PRS00002'), montant: 500.1, site: 'B' },
        { analytique: a('CTN00034', 'P1', 'PRS00003'), montant: 2000.2, site: 'A' }, { analytique: a('CTN00035', 'P2', 'PRS00004'), montant: -100, site: 'C' }, { montant: 50 },
    ];
    assert.deepEqual(totauxParAxe(lignes, 'contrat').map(t => [t.cle, t.code, t.montant, t.lignes]), [
        ['(non affecté) › (non affecté) › (non affecté) › (non affecté) › (non affecté)', '(non affecté)', 50, 1],
        ['ZEN › LYO › LN › CLI00012 › CTN00034', 'CTN00034', 3500.3, 3],
        ['ZEN › LYO › LN › CLI00012 › CTN00035', 'CTN00035', -100, 1],
    ]);
    assert.deepEqual(totauxParAxe(lignes, 'client').map(t => [t.code, t.montant]), [['(non affecté)', 50], ['CLI00012', 3400.3]]);
    assert.deepEqual(totauxParAxe(lignes, 'societe').map(t => [t.cle, t.code, t.montant]), [['(non affecté)', '(non affecté)', 50], ['ZEN', 'ZEN', 3400.3]]);
    assert.deepEqual(totauxParAxe(lignes.slice(0, 2), 'site').map(t => [t.axes.site, t.code, t.montant]), [['A', 'CTN00034', 1000], ['B', 'CTN00034', 500.1]]);
});
