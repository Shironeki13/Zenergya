// Révision des prix : dates, indices datés, coefficient, application à la facturation (calcul pur) : npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    addMonthsToPeriod, calendrierEnClair, datePublicationValeur, formuleEnClair, indiceEnClair, parseAnchor, reglageRevision, revisionAt, revisionConfig, revisionDatesWithin, revisionInForce, revisionText, type RevisionConfig,
} from '../src/lib/billing/revision';
import { dueInvoiceLines, type BillingInput } from '../src/lib/billing/contract-billing';
import type { Index, IndexValue, RevisionRule } from '../src/lib/types';

const rule: RevisionRule = {
    id: 'r', code: 'P2-AB', name: 'P2', type: 'PONDERE_A_B', nbMonths: 3, lagMonths: 1, paramA: 0.15, paramB: 0.85,
    indices: [{ indexId: 'ichte', coefficient: 0.6 }, { indexId: 'fsd2', coefficient: 0.4 }],
};
const indices: Index[] = [
    { id: 'ichte', code: 'ICHT-E', label: '', unit: '', active: true },
    { id: 'fsd2', code: 'FSD2', label: '', unit: '', active: true },
    { id: 'calc', code: 'CALC', label: '', unit: '', active: true, type: 'calculated', formula: 'ICHT-E * 2' },
];
const months = (from: string, n: number) => Array.from({ length: n }, (_, i) => addMonthsToPeriod(from, i));
const values: IndexValue[] = [
    ...months('2025-01', 24).map((period, i) => ({ id: `e${i}`, indexId: 'ichte', period, value: 100 + i })),
    ...months('2025-01', 24).map((period, i) => ({ id: `f${i}`, indexId: 'fsd2', period, value: 200 + 2 * i })),
];
const base = [{ indexId: 'ichte', value: 100, period: '2025-01' }, { indexId: 'fsd2', value: 200, period: '2025-01' }];
const config = (patch: Partial<RevisionConfig> = {}): RevisionConfig => ({ rule, base, months: 12, anchor: '2025-07-01', start: '2025-07-01', fromStart: false, ...patch });

test('dates de révision : anniversaire, prix de base la première année sauf « dès le début », coupures', () => {
    assert.equal(parseAnchor('01/01'), '01-01');
    assert.equal(parseAnchor('07-01'), '07-01');
    assert.equal(parseAnchor('31/02'), null);
    assert.equal(revisionInForce(config(), '2025-08-10'), null);
    assert.equal(revisionInForce(config(), '2026-06-30'), null);
    assert.equal(revisionInForce(config(), '2026-07-01'), '2026-07-01');
    assert.equal(revisionInForce(config({ fromStart: true }), '2025-08-10'), '2025-07-01');
    const janvier = config({ anchor: '2025-01-01' });
    assert.equal(revisionInForce(janvier, '2025-12-31'), null);
    assert.equal(revisionInForce(janvier, '2026-01-01'), '2026-01-01');
    assert.equal(revisionInForce(config({ months: 3 }), '2025-11-15'), '2025-10-01');
    assert.deepEqual(revisionDatesWithin(janvier, '2025-10-01', '2026-03-31'), ['2026-01-01']);
    assert.deepEqual(revisionDatesWithin(janvier, '2026-01-01', '2026-03-31'), []);
    const cfg = revisionConfig({ revisionRuleId: 'r', revisionAnchor: '01/01', revisionMonths: 6 }, '2025-07-01', [rule]);
    assert.deepEqual(cfg && !('error' in cfg) && [cfg.anchor, cfg.months], ['2025-01-01', 6]);
    assert.equal(revisionConfig({}, '2025-07-01', [rule]), null, 'sans règle : prix ferme');
    assert.match((revisionConfig({ revisionRuleId: 'r', revisionMonths: 5 }, '2025-07-01', [rule]) as { error: string }).error, /1, 3, 6 ou 12/);
});

test('coefficient : indices des mois précédant la révision, moyenne, a + b × Σ, arrondi ; données manquantes bloquantes', () => {
    // Révision du 01/07/2026, décalage 1, moyenne 3 : avril à juin 2026 (rangs 15 à 17).
    const r = revisionAt(config(), '2026-07-01', indices, values);
    assert.ok(!('error' in r));
    assert.deepEqual(r.indices.map(i => [i.code, i.periods, i.value]), [['ICHT-E', ['2026-04', '2026-05', '2026-06'], 116], ['FSD2', ['2026-04', '2026-05', '2026-06'], 232]]);
    // 0,15 + 0,85 × (0,6 × 1,16 + 0,4 × 1,16) = 1,136
    assert.equal(r.coefficient, 1.136);
    assert.match(revisionText(r), /prix révisé au 01\/07\/2026 \(P2-AB, coefficient 1,1360 : ICHT-E moy\. 2026-04→2026-06 : 116 \/ base 2025-01 : 100/);
    assert.equal((revisionAt(config({ rule: { ...rule, lagMonths: 3, nbMonths: 1 } }), '2026-07-01', indices, values) as { indices: { periods: string[] }[] }).indices[0].periods[0], '2026-04');
    assert.equal((revisionAt(config({ rule: { ...rule, type: 'PONDERE_SIMPLE', decimals: 2 } }), '2026-07-01', indices, values) as { coefficient: number }).coefficient, 1.16);
    assert.equal((revisionAt(config({ rule: { ...rule, type: 'FIXE' } }), '2026-07-01', indices, []) as { coefficient: number }).coefficient, 1);
    assert.match((revisionAt(config(), '2027-07-01', indices, values) as { error: string }).error, /ICHT-E sans valeur pour 2027-04, 2027-05, 2027-06/);
    assert.match((revisionAt(config({ base: base.slice(1) }), '2026-07-01', indices, values) as { error: string }).error, /valeur de base \(I0\) de l'indice ICHT-E/);
    // Indice calculé : valeur obtenue par sa formule.
    const calc = revisionAt(config({ rule: { ...rule, type: 'MONO_MOIS', nbMonths: 1, indices: [{ indexId: 'calc', coefficient: 1 }] }, base: [{ indexId: 'calc', value: 200, period: '2025-01' }] }), '2026-07-01', indices, values);
    assert.equal((calc as { coefficient: number }).coefficient, 1.17);
});

const input: BillingInput = {
    contract: { id: 'k', siteIds: ['s'], activityIds: ['p2'], startDate: '2025-07-01', endDate: '2027-06-30', billingSchedule: 'Trimestriel' },
    sites: [{ id: 's', name: 'Site', amountsSource: 'services' }],
    services: [{
        id: 'a', siteId: 's', contractId: 'k', activityId: 'p2', price: 4000, startDate: '2025-07-01', vatRateId: 'v', billingTermId: 'echoir',
        revisionRuleId: 'r', initialIndexValues: base, revisionAnchor: '01-01',
    }],
    activities: [{ id: 'p2', code: 'P2', label: 'Maintenance' }],
    vatRates: [{ id: 'v', code: 'TVA20', rate: 20 }],
    schedules: [], terms: [{ id: 'echoir', name: 'À échoir' }],
    revisionRules: [rule], indices, indexValues: values,
};

test('facturation : prix de base avant la première révision, coefficient ensuite, imprimé sur la ligne', () => {
    const due = dueInvoiceLines(input, [], '2026-01-01');
    assert.deepEqual(due.errors, []);
    assert.deepEqual(due.lines.map(l => [l.periodStartDate, l.baseAmount ?? null, l.total, l.revision?.coefficient ?? null]), [
        ['2025-07-01', null, 1000, null],
        ['2025-10-01', null, 1000, null],
        // Révision du 01/01/2026 : indices d'oct. à déc. 2025 (moyennes 110 et 220) → 0,15 + 0,85 × 1,10 = 1,085.
        ['2026-01-01', 1000, 1085, 1.085],
    ]);
    assert.match(due.lines[2].description, /prix révisé au 01\/01\/2026 \(P2-AB, coefficient 1,0850/);
});

test('échéance coupée à la date de révision ; coefficient déjà facturé réutilisé ; indice manquant bloquant', () => {
    // Révision au 01/02 : le trimestre de janvier à mars est coupé au 01/02 (31 jours au prix de base, 59 révisés).
    const feb: BillingInput = { ...input, services: [{ ...input.services[0], revisionAnchor: '02-01' }] };
    const due = dueInvoiceLines(feb, [{ lineItems: [{ itemKey: 'svc:a', periodEndDate: '2025-12-31' }] }], '2026-01-01');
    assert.deepEqual(due.lines.map(l => [l.periodStartDate, l.periodEndDate, l.total, l.revision?.date ?? null]), [
        ['2026-01-01', '2026-01-31', 344.44, null],                    // 1 000 × 31/90
        ['2026-02-01', '2026-03-31', 716.85, '2026-02-01'],            // 1 000 × 59/90 × 1,0935 (nov. 2025 à janv. 2026 : 111 / 222)
    ]);
    // Une révision déjà facturée garde son coefficient, même si les indices ont été corrigés depuis.
    const frozen = { date: '2026-01-01', coefficient: 1.05, rule: 'P2-AB', indices: [] };
    const again = dueInvoiceLines(input, [{ lineItems: [{ itemKey: 'svc:a', periodEndDate: '2026-03-31', revision: frozen }] }], '2026-04-01');
    assert.equal(again.lines[0].revision!.coefficient, 1.05);
    assert.equal(again.lines[0].total, 1050);
    const missing = dueInvoiceLines({ ...input, indexValues: values.filter(v => v.period !== '2025-10') }, [], '2026-01-01');
    assert.match(missing.errors[0], /Révision impossible : P2 sur le site Site, indice ICHT-E sans valeur pour 2025-10/);
});

test('arrondi au supérieur (« au millième supérieur ») : cas 13 HABITAT, P3 = P3₀ × (0,15 + 0,85 × BT40 / BT40₀)', () => {
    const bt40: Index[] = [{ id: 'bt40', code: 'BT40_2010', label: '', unit: '', active: true }];
    const v: IndexValue[] = [{ id: 'b', indexId: 'bt40', period: '2026-01', value: 131.6 }];
    const r13: RevisionRule = { id: 'p3', code: 'P3-BT40', name: 'P3', type: 'PONDERE_A_B', nbMonths: 1, lagMonths: 0, paramA: 0.15, paramB: 0.85, decimals: 3, indices: [{ indexId: 'bt40', coefficient: 1 }] };
    const cfg = (r: RevisionRule): RevisionConfig => ({ rule: r, base: [{ indexId: 'bt40', value: 124.6, period: '2023-01' }], months: 12, anchor: '2024-01-01', start: '2023-07-01', fromStart: false });
    // 0,15 + 0,85 × 131,6 / 124,6 = 1,047753 : 1,048 au supérieur, 1,048 au plus proche ; 6 décimales : valeur de CMI.
    assert.equal((revisionAt(cfg({ ...r13, rounding: 'up' }), '2026-01-01', bt40, v) as { coefficient: number }).coefficient, 1.048);
    assert.equal((revisionAt(cfg({ ...r13, decimals: 6 }), '2026-01-01', bt40, v) as { coefficient: number }).coefficient, 1.047753);
    // Au supérieur dès le premier millième entamé ; une valeur ronde reste ronde.
    const v2: IndexValue[] = [{ id: 'b', indexId: 'bt40', period: '2026-01', value: 124.6 * (1.0401 - 0.15) / 0.85 }];
    assert.equal((revisionAt(cfg({ ...r13, rounding: 'up' }), '2026-01-01', bt40, v2) as { coefficient: number }).coefficient, 1.041);
    assert.equal((revisionAt(cfg({ ...r13 }), '2026-01-01', bt40, v2) as { coefficient: number }).coefficient, 1.04);
    const v3: IndexValue[] = [{ id: 'b', indexId: 'bt40', period: '2026-01', value: 124.6 }];
    assert.equal((revisionAt(cfg({ ...r13, rounding: 'up' }), '2026-01-01', bt40, v3) as { coefficient: number }).coefficient, 1);
});

test('révision du contrat par activité : héritée par les prestations sans règle ; la règle de la prestation prime', () => {
    const { revisionRuleId: _r, initialIndexValues: _i, revisionAnchor: _a, ...sansRegle } = input.services[0];
    const herite: BillingInput = {
        ...input, services: [sansRegle],
        contract: { ...input.contract, revisions: [{ activityId: 'p2', revisionRuleId: 'r', initialIndexValues: base, revisionAnchor: '01-01' }] },
    };
    const due = dueInvoiceLines(herite, [], '2026-01-01');
    assert.deepEqual(due.errors, []);
    assert.deepEqual(due.lines.map(l => [l.periodStartDate, l.total, l.revision?.coefficient ?? null]), [['2025-07-01', 1000, null], ['2025-10-01', 1000, null], ['2026-01-01', 1085, 1.085]]);
    // Autre activité : rien d'hérité (prix ferme).
    const autre: BillingInput = { ...herite, contract: { ...herite.contract, revisions: [{ activityId: 'p3', revisionRuleId: 'r', initialIndexValues: base }] } };
    assert.equal(dueInvoiceLines(autre, [], '2026-01-01').lines[2].total, 1000);
    // La prestation a sa règle (FIXE) : elle prime sur celle du contrat.
    const fixe: RevisionRule = { id: 'fixe', code: 'FERME', name: 'Prix ferme', type: 'FIXE', nbMonths: 1, indices: [] };
    const propre: BillingInput = { ...herite, revisionRules: [rule, fixe], services: [{ ...sansRegle, revisionRuleId: 'fixe' }] };
    assert.equal(dueInvoiceLines(propre, [], '2026-01-01').lines[2].total, 1000);
});

test('mode de révision de la prestation : contrat (même avec une règle ancienne), propre, prix ferme', () => {
    const contrat = [{ activityId: 'p2', revisionRuleId: 'rc', initialIndexValues: [] }];
    assert.equal(reglageRevision({ activityId: 'p2' }, contrat)?.source, 'contrat');
    assert.equal(reglageRevision({ activityId: 'p2', revisionRuleId: 'rp' }, contrat)?.revisionRuleId, 'rp');
    assert.equal(reglageRevision({ activityId: 'p2', revisionRuleId: 'rp', revisionMode: 'contrat' }, contrat)?.revisionRuleId, 'rc');
    assert.equal(reglageRevision({ activityId: 'p2', revisionRuleId: 'rp', revisionMode: 'propre' }, contrat)?.source, 'prestation');
    assert.equal(reglageRevision({ activityId: 'p2', revisionMode: 'ferme' }, contrat), null);
    assert.equal(reglageRevision({ activityId: 'p3' }, contrat), null);
});

test('présentation en clair : formule, indice retenu, calendrier', () => {
    const ix = [{ id: 'i', code: 'ICHT-TS' }, { id: 'f', code: 'FSD2' }];
    const p2: RevisionRule = { id: 'r', code: 'P2-ICHT', name: '', type: 'PONDERE_A_B', nbMonths: 1, lagMonths: 1, paramA: 0.15, paramB: 0.85, decimals: 3, rounding: 'up', indices: [{ indexId: 'i', coefficient: 1 }] };
    assert.equal(formuleEnClair(p2, ix), 'Prix = Prix₀ × (0,15 + 0,85 × ICHT-TS / ICHT-TS₀)');
    assert.equal(formuleEnClair({ ...p2, type: 'PONDERE_SIMPLE', indices: [{ indexId: 'i', coefficient: 0.6 }, { indexId: 'f', coefficient: 0.4 }] }, ix), 'Prix = Prix₀ × (0,6 × ICHT-TS / ICHT-TS₀ + 0,4 × FSD2 / FSD2₀)');
    assert.equal(formuleEnClair({ ...p2, type: 'FIXE' }, ix), 'Prix ferme : le prix ne varie pas.');
    assert.equal(indiceEnClair(p2, '01-01'), 'Indice du mois qui précède la révision (décembre) ; coefficient arrondi à 3 décimales, au supérieur.');
    assert.equal(indiceEnClair({ ...p2, lagMonths: 0, rounding: undefined }, '01-01'), 'Indice du mois de la révision (janvier) ; coefficient arrondi à 3 décimales.');
    assert.equal(indiceEnClair({ ...p2, nbMonths: 3 }, '07-01'), 'Moyenne des 3 mois finissant le mois qui précède la révision (jusqu\'à juin) ; coefficient arrondi à 3 décimales, au supérieur.');
    assert.equal(calendrierEnClair({ revisionAnchor: '01-01' }, '2023-07-01'), 'Révisé chaque 01/01, première révision le 01/01/2024 (prix de base avant).');
    assert.equal(calendrierEnClair({ revisionAnchor: '01/01', revisionFromStart: true }, '2023-07-01'), 'Révisé chaque 01/01, dès le début du contrat.');
    assert.equal(calendrierEnClair({ revisionMonths: 6 }, '2025-07-01'), 'Révisé tous les 6 mois à partir du 01/07, première révision le 01/01/2026 (prix de base avant).');
});

test('indice retenu : valeur du mois (dernière connue si absente) ou dernier indice publié (à la révision ou à la facture)', () => {
    const bt: Index[] = [{ id: 'bt', code: 'BT40', label: '', unit: '', active: true, publicationDelayDays: 75 }];
    // BT40 réel : oct. 2025 → janv. 2026 ; janvier publié le 15/04/2026 (date connue), les autres estimés (fin de mois + 75 j).
    const v: IndexValue[] = [
        { id: 'a', indexId: 'bt', period: '2025-10', value: 130.0 }, { id: 'b', indexId: 'bt', period: '2025-11', value: 130.4 },
        { id: 'c', indexId: 'bt', period: '2025-12', value: 130.1 }, { id: 'd', indexId: 'bt', period: '2026-01', value: 131.6, publicationDate: '2026-04-15' },
    ];
    const r: RevisionRule = { id: 'p3', code: 'P3', name: '', type: 'PONDERE_A_B', nbMonths: 1, lagMonths: 0, paramA: 0.15, paramB: 0.85, decimals: 6, indices: [{ indexId: 'bt', coefficient: 1 }] };
    const cfg = (rule: RevisionRule): RevisionConfig => ({ rule, base: [{ indexId: 'bt', value: 124.6, period: '2023-01' }], months: 12, anchor: '2024-01-01', start: '2023-07-01', fromStart: false });
    const periode = (rule: RevisionRule, date: string, jour?: string) => (revisionAt(cfg(rule), date, bt, v, jour) as { indices: { periods: string[] }[] }).indices?.[0].periods[0] ?? (revisionAt(cfg(rule), date, bt, v, jour) as { error: string }).error;
    // Valeur du mois : janvier 2026 (décalage 0).
    assert.equal(periode(r, '2026-01-01'), '2026-01');
    // Février absent : bloquant, sauf « dernière valeur connue » (janvier).
    assert.match(periode(r, '2026-02-01'), /BT40 sans valeur pour 2026-02/);
    assert.equal(periode({ ...r, missingValue: 'derniere-connue' }, '2026-02-01'), '2026-01');
    // Dernier publié au 01/01/2026 : octobre (estimé publié le 14/01) non, septembre absent → aucune ; au 20/01 : octobre.
    const pub: RevisionRule = { ...r, indexSelection: 'publication' };
    assert.match(periode(pub, '2026-01-01'), /aucune valeur publiée au 01\/01\/2026/);
    assert.equal(periode(pub, '2026-01-20'), '2025-10');
    // À la date de facturation (facture du 20/04/2026 pour la révision du 01/01) : janvier, publié le 15/04.
    assert.equal(periode({ ...pub, publicationReference: 'facturation' }, '2026-01-01', '2026-04-20'), '2026-01');
    assert.equal(periode({ ...pub, publicationReference: 'facturation' }, '2026-01-01', '2026-04-10'), '2025-12');
    // Sans date ni délai de publication : message explicite.
    const sansDelai = revisionAt(cfg(pub), '2026-03-01', [{ ...bt[0], publicationDelayDays: undefined }], v.slice(0, 3)) as { error: string };
    assert.match(sansDelai.error, /dates de publication inconnues : renseignez le délai de publication/);
    assert.equal(indiceEnClair({ ...pub, publicationReference: 'facturation' }), 'Dernier indice publié à la date de la facture (la première après la révision) ; coefficient arrondi à 6 décimales.');
    assert.equal(datePublicationValeur({ period: '2025-12' }, { publicationDelayDays: 75 }), '2026-03-16');
    // Indices connus 3 mois avant (révision au 20/04/2026, connus au 20/01/2026) : octobre 2025, comme au 20/01.
    assert.equal(periode({ ...pub, publicationOffsetMonths: 3 }, '2026-04-20'), '2025-10');
    assert.equal(periode(pub, '2026-04-20'), '2026-01');
    assert.equal(indiceEnClair({ ...pub, publicationOffsetMonths: 3 }), 'Dernier indice publié 3 mois avant la date de révision (indices connus à cette date) ; coefficient arrondi à 6 décimales.');
});
