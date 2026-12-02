// Contrathèque : documents d'un contrat et annexes (émulateur) : npm run test:billing
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '../src/lib/firebase-admin';
import { ajouterAnnexe, documentsContrat, montantReviseContratheque, retirerAnnexe } from '../src/services/contratheque-admin';

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('À lancer via « npm run test:billing » (émulateur requis).');
const set = (c: string, id: string, data: object) => adminDb.collection(c).doc(id).set(data);

before(async () => {
    await set('contracts', 'cq-k', { contractNumber: 'CTN-97701', clientId: 'cq-c', clientName: 'Client CQ', status: 'Actif', validationStatus: 'validated', documents: [{ name: 'CCAP', type: 'CCAP', url: 'https://drive.example/ccap' }] });
    await set('amendments', 'cq-a', { contractId: 'cq-k', effectiveDate: '2025-01-01', description: 'Avenant 1', validationStatus: 'validated', documentUrl: 'https://x/a.pdf' });
    await set('renewals', 'cq-r', { contractId: 'cq-k', effectiveDate: '2029-07-01', duration: '1 an', validationStatus: 'pending_validation' });
    await set('amendments', 'cq-autre', { contractId: 'autre', effectiveDate: '2025-01-01', description: 'Autre contrat' });
});

test('documents du contrat par typologie ; annexes ajoutées puis retirées ; contrôles', async () => {
    const d = await documentsContrat('cq-k');
    assert.deepEqual([d.total, d.categories.base.length, d.categories.avenant.length, d.categories.reconduction[0].etat], [3, 1, 1, 'attente']);
    const a = await ajouterAnnexe('cq-k', { nom: ' Inventaire 2026 ', categorie: 'Inventaire', url: 'https://x/inv.pdf', fichier: 'inv.pdf' }, 'admin@example.com');
    const b = await ajouterAnnexe('cq-k', { nom: 'Plan', url: 'https://x/plan.pdf' }, 'admin@example.com');
    const apres = await documentsContrat('cq-k');
    assert.deepEqual(apres.categories.annexe.map(x => x.titre).sort(), ['Inventaire 2026', 'Plan']);
    await retirerAnnexe('cq-k', a.id);
    assert.deepEqual((await adminDb.collection('contracts').doc('cq-k').get()).get('annexes').map((x: { id: string }) => x.id), [b.id]);
    await assert.rejects(ajouterAnnexe('cq-k', { nom: '', url: 'https://x' }, 'a'), /Nom du document obligatoire/);
    await assert.rejects(ajouterAnnexe('cq-k', { nom: 'X', url: 'javascript:alert(1)' }, 'a'), /Adresse du document invalide/);
    await assert.rejects(retirerAnnexe('cq-k', 'inconnue'), /Annexe introuvable/);
    await assert.rejects(documentsContrat('absent'), /Contrat introuvable/);
});

test('montant des prestations au prix révisé du jour, sur le périmètre', async () => {
    await set('indices', 'cq-ix', { code: 'CQIX', label: '', unit: '', active: true });
    for (const [p, v] of [['2025-12', 100], ['2026-11', 110]] as const) await set('indexValues', `cq-ix-${p}`, { indexId: 'cq-ix', period: p, value: v });
    await set('revisionRules', 'cq-r', { code: 'CQR', name: 'CQ', type: 'MONO_MOIS', nbMonths: 1, lagMonths: 1, decimals: 4, indices: [{ indexId: 'cq-ix', coefficient: 1 }] });
    await set('contracts', 'cq-k2', { contractNumber: 'CTN-97702', clientId: 'cq-c2', status: 'Actif', validationStatus: 'validated', startDate: '2025-01-01', endDate: '2030-12-31',
        revisions: [{ activityId: 'cq-p2', revisionRuleId: 'cq-r', initialIndexValues: [{ indexId: 'cq-ix', value: 100, period: '2025-12' }], revisionAnchor: '12-01', revisionMonths: 12 }] });
    await set('activities', 'cq-p2', { code: 'P2CQ', label: 'P2' });
    await set('sites', 'cq-site', { code: 'SIT-97702', name: 'Site CQ', clientId: 'cq-c2', contractId: 'cq-k2' });
    await set('services', 'cq-s1', { siteId: 'cq-site', contractId: 'cq-k2', activityId: 'cq-p2', price: 1000, startDate: '2025-01-01', isActive: true });
    await set('services', 'cq-s2', { siteId: 'cq-site', contractId: 'cq-k2', activityId: 'cq-p2', price: 500, startDate: '2025-01-01', isActive: true, revisionMode: 'ferme' });
    // Révision du 01/12/2026 : indice de novembre 2026 (110) / base 100 → 1,1 ; la prestation à prix ferme reste à 500.
    const m = await montantReviseContratheque(new Set(['cq-c2']), '2026-12-02');
    assert.deepEqual([m.total, m.parActivite, m.revise], [1600, [{ code: 'P2CQ', montant: 1600 }], true]);
    assert.equal((await montantReviseContratheque(new Set(['autre']), '2026-12-02')).total, 0);
});
