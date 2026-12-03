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

import { calculEnClair, ficheRevision } from '../src/lib/billing/fiche-revision';
import type { InvoiceLineItem, RevisionRule } from '../src/lib/types';

test('fiche de révision : formule, indices, coefficient brut et arrondi, lignes (exemple Marseille)', () => {
    const regle = { id: 'r', code: 'MRS-P2', name: 'Marseille P2', type: 'PONDERE_A_B', paramA: 0.15, paramB: 1, nbMonths: 1, decimals: 3, rounding: 'up',
        indices: [{ indexId: 'i-ims', coefficient: 0.6 }, { indexId: 'i-bt', coefficient: 0.25 }] } as unknown as RevisionRule;
    const indices = [{ id: 'i-ims', code: 'IMS', label: 'Industries mécaniques' }, { id: 'i-bt', code: 'BT50', label: 'Rénovation-entretien' }];
    const revision = { date: '2025-10-01', coefficient: 1.057, rule: 'MRS-P2', indices: [
        { code: 'IMS', periods: ['2025-06'], value: 105, base: 100, basePeriod: '2024-06' },
        { code: 'BT50', periods: ['2025-06'], value: 110.5348, base: 100, basePeriod: '2024-06' },
    ] };
    const ligne = (site: string, base: number): InvoiceLineItem => ({ description: 'P2 forfait', siteName: site, quantity: 1, unitPrice: base * 1.057, total: Math.round(base * 105.7) / 100, activityCode: 'P2', baseAmount: base, periodStartDate: '2026-01-01', periodEndDate: '2026-03-31', revision });
    const [s, ...autres] = ficheRevision([ligne('École A', 1000), ligne('École B', 2000), { description: 'ferme', quantity: 1, unitPrice: 10, total: 10, activityCode: 'P3' }], [regle], indices);
    assert.equal(autres.length, 0);
    assert.equal(s.brut, 1.056337);
    assert.equal(s.coefficient, 1.057);
    assert.equal(s.arrondi, '3 décimales, au supérieur');
    assert.match(s.formule!, /^Prix révisé = prix de base × \(0,15 \+ 0,6 × IMS \/ IMS de base \+ 0,25 × BT50 \/ BT50 de base\)$/);
    assert.deepEqual(s.lignes.map(l => [l.site, l.base, l.revise]), [['École A', 1000, 1057], ['École B', 2000, 2114]]);
    assert.equal(calculEnClair(s), '0,15 + 0,6 × 105 / 100 + 0,25 × 110,5348 / 100 = 1,056337, arrondi à 1,057');
    // Règle absente du paramétrage : pas de coefficient recalculé, le coefficient figé reste affiché.
    assert.equal(ficheRevision([ligne('A', 1)], [], indices)[0].brut, null);
});
