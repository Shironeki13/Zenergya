// Pièces jointes aux factures : sélection (bon de commande de l'engagement, annexes du contrat) et alertes de taille.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertesTaille, nomSur, piecesPourFacture, type AnnexeFacture, type PieceJointe } from '../src/lib/billing/pieces-jointes';

const pj = (nom: string, taille = 100_000): PieceJointe => ({ id: nom, nom, path: `p/${nom}`, taille, sha256: 'x', deposeLe: '2026-01-01', deposePar: 'a@b.fr' });
const annexe = (nom: string, extra: Partial<AnnexeFacture> = {}): AnnexeFacture => ({ ...pj(nom), mode: 'toujours', ...extra });
const contrat = {
    chorus: { framework: 'A1' as const, legalCommitments: [
        { number: 'EJ-2025', startDate: '2025-01-01', endDate: '2025-12-31', piece: pj('bc-2025.pdf') },
        { number: 'EJ-2026', startDate: '2026-01-01', endDate: '2026-09-30', piece: pj('bc-2026.pdf') },
        { number: 'EJ-2026-T4', startDate: '2026-10-01' },
    ] },
    annexesFacture: [
        annexe('cgv.pdf'),
        annexe('revision-2026.pdf', { mode: 'periode', du: '2026-01-01', au: '2026-12-31' }),
        annexe('pv.pdf', { mode: 'prochaine' }),
        annexe('pv-ancien.pdf', { mode: 'prochaine', utiliseePar: { factureId: 'f', numero: 'FA-1', le: '2026-01-01' } }),
        annexe('site-a.pdf', { siteId: 'A' }),
    ],
};
const noms = (f: Parameters<typeof piecesPourFacture>[1]) => piecesPourFacture(contrat, f).map(p => `${p.origine}:${p.piece.nom}`);

test('bon de commande de l\'engagement en vigueur à la date de la facture, puis annexes', () => {
    assert.deepEqual(noms({ date: '2026-04-02', debut: '2026-01-01', fin: '2026-03-31' }),
        ['engagement:bc-2026.pdf', 'contrat:cgv.pdf', 'contrat:revision-2026.pdf', 'ponctuelle:pv.pdf']);
    // Engagement sans bon de commande déposé : rien pour lui.
    assert.deepEqual(noms({ date: '2026-10-05', debut: '2026-07-01', fin: '2026-09-30' }).slice(0, 1), ['contrat:cgv.pdf']);
});

test('période : recoupement avec la période facturée ; site : réservé aux factures du site', () => {
    assert.ok(!noms({ date: '2026-01-05', debut: '2025-10-01', fin: '2025-12-31' }).includes('contrat:revision-2026.pdf'));
    assert.ok(noms({ date: '2026-01-05', debut: '2025-12-01', fin: '2026-01-31' }).includes('contrat:revision-2026.pdf'));
    assert.ok(noms({ date: '2026-04-02', siteId: 'A' }).includes('contrat:site-a.pdf'));
    assert.ok(!noms({ date: '2026-04-02', siteId: 'B' }).includes('contrat:site-a.pdf'));
    assert.ok(!noms({ date: '2026-04-02' }).includes('contrat:site-a.pdf'));
});

test('alertes : pièce au-delà de 4 Mo ; PDF fusionné au-delà de 4 Mo puis de 10 Mo', () => {
    const M = 1024 * 1024;
    assert.deepEqual(alertesTaille([{ nom: 'a', taille: 3 * M }], 'separees'), []);
    assert.match(alertesTaille([{ nom: 'a', taille: 5 * M }], 'separees')[0], /au-delà des 4 Mo/);
    assert.match(alertesTaille([{ nom: 'a', taille: 3 * M }, { nom: 'b', taille: 2 * M }], 'fusionnees')[0], /PDF fusionné .* 4 Mo visés/);
    assert.match(alertesTaille([{ nom: 'a', taille: 3.9 * M }, { nom: 'b', taille: 3.9 * M }, { nom: 'c', taille: 3.9 * M }], 'fusionnees').at(-1)!, /10 Mo acceptés/);
    assert.equal(nomSur('Bon de commande n°44285 (signé).pdf'), 'Bon_de_commande_n_44285_signe_.pdf');
});
