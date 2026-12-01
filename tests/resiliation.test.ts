// Résiliation : la facturation s'arrête à la date d'effet, le contrat résilié reste parcouru le temps du reliquat
// (calcul pur) : npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { billingItems, dueInvoiceLines, finFacturation, type BillingInput } from '../src/lib/billing/contract-billing';
import { contratParcouru, RELIQUAT_JOURS, STATUTS_PARCOURUS } from '../src/lib/billing/contrats-facturables';

/** Contrat P2 de 12 000 € HT/an, trimestriel à échoir, jusqu'au 31/12/2029. */
const contract = {
    id: 'k', siteIds: ['s1'], activityIds: ['p2'],
    startDate: '2025-01-01', endDate: '2029-12-31', billingSchedule: 'Trimestriel',
};
const base: BillingInput = {
    contract,
    sites: [{ id: 's1', name: 'Chaufferie', amountsSource: 'services' }],
    services: [{ id: 'a', siteId: 's1', contractId: 'k', activityId: 'p2', price: 12000, startDate: '2025-01-01', endDate: '', scheduleId: 'trim', billingTermId: 'ta' }],
    activities: [{ id: 'p2', code: 'P2', label: 'Conduite et petit entretien', vatRateId: 'tva20' }],
    vatRates: [{ id: 'tva20', code: 'TVA20', rate: 20 }],
    schedules: [{ id: 'trim', name: 'Trimestriel' }],
    terms: [{ id: 'ta', name: 'À échoir' }],
};
const resilie = (terminationDate: unknown): BillingInput => ({ ...base, contract: { ...contract, terminationDate } });

test('fin de facturation : la date de résiliation si elle précède la fin du contrat, sinon la fin', () => {
    assert.equal(finFacturation({ endDate: '2029-12-31' }), '2029-12-31');
    assert.equal(finFacturation({ endDate: '2029-12-31', terminationDate: '2027-12-31' }), '2027-12-31');
    // Résiliation postérieure à la fin, illisible ou vide : la fin du contrat s'applique.
    assert.equal(finFacturation({ endDate: '2029-12-31', terminationDate: '2030-06-30' }), '2029-12-31');
    assert.equal(finFacturation({ endDate: '2029-12-31', terminationDate: 'n/a' }), '2029-12-31');
    assert.equal(finFacturation({ endDate: '2029-12-31', terminationDate: '' }), '2029-12-31');
    // Formats lus dans Firestore : ISO complet (validation) et Timestamp (toDate).
    assert.equal(finFacturation({ endDate: { toDate: () => new Date('2029-12-31T12:00:00Z') }, terminationDate: '2027-12-31T00:00:00.000Z' }), '2027-12-31');
    assert.equal(finFacturation({ terminationDate: '2027-12-31' }), null);
});

test('échéancier : rien après la date d\'effet de la résiliation, dernière échéance au prorata', () => {
    const { items, errors } = billingItems(resilie('2027-11-15'));
    assert.deepEqual(errors, []);
    assert.deepEqual(items.map(i => [i.key, i.from, i.to]), [['svc:a', '2025-01-01', '2027-11-15']]);

    // Tout facturé jusqu'au 30/09/2027 : il reste le trimestre d'octobre, coupé au 15/11/2027 (46 jours sur 92).
    const facture = { lineItems: [{ itemKey: 'svc:a', periodEndDate: '2027-09-30' }] };
    const due = dueInvoiceLines(resilie('2027-11-15'), [facture], '2029-12-31');
    assert.deepEqual(due.errors, []);
    assert.deepEqual(due.lines.map(l => [l.periodStartDate, l.periodEndDate, l.total]), [['2027-10-01', '2027-11-15', 1500]]);
});

test('échéancier : sans résiliation, rien ne change (non-régression)', () => {
    const facture = { lineItems: [{ itemKey: 'svc:a', periodEndDate: '2027-09-30' }] };
    const due = dueInvoiceLines(base, [facture], '2028-03-31');
    assert.deepEqual(due.lines.map(l => [l.periodStartDate, l.periodEndDate, l.total]), [
        ['2027-10-01', '2027-12-31', 3000],
        ['2028-01-01', '2028-03-31', 3000],
    ]);
});

test('contrats parcourus : actifs toujours ; résiliés jusqu\'à l\'effet, puis le temps du reliquat', () => {
    assert.deepEqual([...STATUTS_PARCOURUS], ['Actif', 'Résilié']);
    assert.equal(RELIQUAT_JOURS, 365);
    const jour = '2026-12-01';
    assert.equal(contratParcouru({ status: 'Actif', endDate: '2025-01-01' }, jour, false), true);
    for (const status of ['Brouillon', 'Terminé', undefined]) assert.equal(contratParcouru({ status, endDate: '2029-12-31' }, jour, true), false);

    // Résiliation validée, effet futur : parcouru partout (facturation groupée, suivi, prévisionnel).
    const futur = { status: 'Résilié', endDate: '2029-12-31', terminationDate: '2027-12-31' };
    assert.equal(contratParcouru(futur, jour, true), true);
    assert.equal(contratParcouru(futur, jour, false), true);
    // Effet le jour même : encore un jour à facturer.
    assert.equal(contratParcouru({ ...futur, terminationDate: jour }, jour, false), true);

    // Effet passé depuis moins d'un an : reliquat seulement (pas de prévisionnel).
    const recent = { ...futur, terminationDate: '2026-06-30' };
    assert.equal(contratParcouru(recent, jour, true), true);
    assert.equal(contratParcouru(recent, jour, false), false);
    // Bornes du reliquat : 365 jours inclus, 366 exclus.
    assert.equal(contratParcouru({ ...futur, terminationDate: '2025-12-01' }, jour, true), true);
    assert.equal(contratParcouru({ ...futur, terminationDate: '2025-11-30' }, jour, true), false);

    // Sans date de résiliation : la fin du contrat sert de borne ; sans fin lisible, non parcouru.
    assert.equal(contratParcouru({ status: 'Résilié', endDate: '2027-06-30' }, jour, false), true);
    assert.equal(contratParcouru({ status: 'Résilié' }, jour, true), false);
});
