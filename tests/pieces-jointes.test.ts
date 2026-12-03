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

import { moisDe, recapSites } from '../src/lib/billing/recap-sites';

test('récapitulatif par site : chiffres de la facture de Marseille (police municipale, T1 2026)', () => {
    const revision = { date: '2025-10-01', coefficient: 1.057, rule: 'R', indices: [] };
    const ligne = (total: number, base: number, debut: string, fin: string): InvoiceLineItem => ({ description: 'P2', quantity: 1, unitPrice: total, total, activityCode: 'P2', siteId: 'police', serviceId: 'svc-police', vatRate: 20, baseAmount: base, periodStartDate: debut, periodEndDate: fin, revision });
    const t1 = { id: 'f1', numero: 'FA-641936', date: '2026-04-02', lignes: [ligne(2062.43, 1951.21, '2026-01-01', '2026-03-31')] };
    const r = recapSites(t1, { annuels: { 'svc-police': 7804.85 }, sites: { police: { nom: 'POLICE MUNICIPALE', numero: '506293' } }, engagements: [{ number: '645290', orderNumber: '44285', budgetLine: '11.112', startDate: '2026-01-01', endDate: '2026-09-30' }] });
    const [l] = r.lignes;
    assert.deepEqual([l.numeroSite, l.annuelBase, l.periodeBase, l.annuelRevise, l.impact, l.periodeHT, l.periodeTTC], ['506293', 7804.85, 1951.21, 8249.73, 111.22, 2062.43, 2474.92]);
    assert.deepEqual([r.engagement!.commande, r.engagement!.ib], ['44285', '11.112']);
    assert.deepEqual([r.engagement!.mois, l.engagementHT, l.engagementTTC, l.factureTTC!.f1, l.resteTTC], [9, 6187.3, 7424.76, 2474.92, 4949.84]);
    // T2 : la facture T1 apparaît dans le suivi du bon de commande ; une facture hors engagement non.
    const t2 = { id: 'f2', numero: 'FA-2', date: '2026-07-02', lignes: [ligne(2062.43, 1951.21, '2026-04-01', '2026-06-30')] };
    const avant = { id: 'f0', numero: 'FA-0', date: '2026-01-05', lignes: [ligne(2000, 2000, '2025-10-01', '2025-12-31')] };
    const r2 = recapSites(t2, { annuels: { 'svc-police': 7804.85 }, engagements: [{ number: '645290', startDate: '2026-01-01', endDate: '2026-09-30' }], autres: [t1, avant] });
    assert.deepEqual(r2.factures.map(f => f.numero), ['FA-641936', 'FA-2']);
    assert.equal(r2.lignes[0].resteTTC, 2474.92);
    // Prestation sans prix annuel connu : forfait extrapolé de la période (trimestre × 4), signalé.
    const r3 = recapSites(t1);
    assert.deepEqual([r3.lignes[0].annuelBase, r3.lignes[0].annuelEstime, r3.engagement], [7804.84, true, undefined]);
    assert.deepEqual([moisDe('2026-01-01', '2026-03-31'), moisDe('2025-10-01', '2026-09-30'), moisDe('2026-01-15', '2026-02-14')], [3, 12, 1]);
});

import { legalCommitmentAt } from '../src/lib/einvoicing';

test('engagement par site : propre au site d\'abord, puis celui de tous les sites ; récapitulatif avec un engagement par ligne', () => {
    const ej = [
        { number: 'EJ-TOUS', startDate: '2026-01-01', endDate: '2026-12-31' },
        { number: 'EJ-POLICE', orderNumber: 'C1', budgetLine: '11.112', startDate: '2026-01-01', endDate: '2026-09-30', siteIds: ['police'] },
    ];
    assert.equal(legalCommitmentAt(ej, '2026-04-02', 'police')?.number, 'EJ-POLICE');
    assert.equal(legalCommitmentAt(ej, '2026-04-02', 'ecole')?.number, 'EJ-TOUS');
    assert.equal(legalCommitmentAt(ej, '2026-04-02')?.number, 'EJ-TOUS');
    assert.equal(legalCommitmentAt(ej, '2026-10-02', 'police')?.number, 'EJ-TOUS');
    assert.equal(legalCommitmentAt([ej[1]], '2026-04-02'), undefined);
    // Bons de commande joints : celui du site (facture d'un site), ceux des sites des lignes (multi-site), sinon le global.
    const k = { chorus: { legalCommitments: ej.map(c => ({ ...c, piece: pj(`${c.number}.pdf`) })) } };
    const bc = (f: Parameters<typeof piecesPourFacture>[1]) => piecesPourFacture(k, f).map(p => p.source);
    assert.deepEqual(bc({ date: '2026-04-02', siteId: 'police' }), ['EJ-POLICE']);
    assert.deepEqual(bc({ date: '2026-04-02', siteIds: ['ecole', 'police'] }), ['EJ-TOUS', 'EJ-POLICE']);
    assert.deepEqual(bc({ date: '2026-04-02' }), ['EJ-TOUS']);
    const l = (siteId: string): InvoiceLineItem => ({ description: 'P2', quantity: 1, unitPrice: 100, total: 100, activityCode: 'P2', siteId, vatRate: 20, periodStartDate: '2026-01-01', periodEndDate: '2026-03-31' });
    const r = recapSites({ id: 'f', numero: 'FA', date: '2026-04-02', lignes: [l('police'), l('ecole')] }, { engagements: ej });
    assert.equal(r.engagement, undefined);
    assert.deepEqual(r.lignes.map(x => [x.siteId, x.engagement?.numero, x.engagement?.ib, x.engagement?.mois, x.engagementHT]), [['ecole', 'EJ-TOUS', undefined, 12, 400], ['police', 'EJ-POLICE', '11.112', 9, 300]]);
});

import { normaliserEngagements, recouvrements } from '../src/lib/billing/engagements';

test('engagements : normalisation (champs vides retirés, tri) et recouvrements de même portée', () => {
    const l = [
        { number: ' EJ-2 ', startDate: '2026-04-01', orderNumber: ' ', budgetLine: '11.112', siteIds: ['b', 'a'] },
        { number: 'EJ-1', startDate: '2026-01-01', endDate: '2026-12-31', comment: '' },
        { number: '', startDate: '2026-01-01' },
        { number: 'EJ-3', startDate: '2026-06-01', siteIds: ['a'] },
    ];
    assert.deepEqual(normaliserEngagements(l), [
        { number: 'EJ-1', startDate: '2026-01-01', endDate: '2026-12-31' },
        { number: 'EJ-2', startDate: '2026-04-01', budgetLine: '11.112', siteIds: ['a', 'b'] },
        { number: 'EJ-3', startDate: '2026-06-01', siteIds: ['a'] },
    ]);
    // EJ-1 (tous) et EJ-2 (sites a, b) : portées différentes, pas d'alerte ; EJ-2 et EJ-3 : site a en commun.
    assert.deepEqual(recouvrements(l, id => id.toUpperCase()), ['Les engagements EJ-2 et EJ-3 se recouvrent (A) : le plus récent sera retenu.']);
});
