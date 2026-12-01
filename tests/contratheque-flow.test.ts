// Contrathèque : documents d'un contrat et annexes (émulateur) : npm run test:billing
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '../src/lib/firebase-admin';
import { ajouterAnnexe, documentsContrat, retirerAnnexe } from '../src/services/contratheque-admin';

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('À lancer via « npm run test:billing » (émulateur requis).');
const set = (c: string, id: string, data: object) => adminDb.collection(c).doc(id).set(data);

before(async () => {
    await set('contracts', 'cq-k', { contractNumber: 'CTN-07701', clientId: 'cq-c', clientName: 'Client CQ', status: 'Actif', validationStatus: 'validated', documents: [{ name: 'CCAP', type: 'CCAP', url: 'https://drive.example/ccap' }] });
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
