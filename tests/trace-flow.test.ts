// Traçabilité : créé / modifié (date, auteur) et journal des collections sensibles (émulateur) : npm run test:billing
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '../src/lib/firebase-admin';
import { avecActeur } from '../src/lib/audit/trace';

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('À lancer via « npm run test:billing » (émulateur requis).');
const journal = async (docId: string) => (await adminDb.collection('journal').where('docId', '==', docId).get()).docs
    .map(d => d.data()).sort((a, b) => String(a.le).localeCompare(String(b.le)));

test('écritures directes : créé / modifié, création conservée ; journal avant → après', async () => {
    const ref = adminDb.collection('clients').doc('tr-c1');
    await avecActeur('alice@example.com', () => ref.set({ name: 'Client A', city: 'Lyon' }));
    let d = (await ref.get()).data()!;
    assert.equal(d.createdBy, 'alice@example.com');
    assert.equal(d.updatedBy, 'alice@example.com');
    const cree = d.createdAt;
    await avecActeur('bob@example.com', () => ref.update({ city: 'Paris' }));
    await avecActeur('bob@example.com', () => ref.set({ name: 'Client A2', city: 'Paris' }));   // écrasement complet
    d = (await ref.get()).data()!;
    assert.deepEqual([d.createdBy, d.createdAt, d.updatedBy], ['alice@example.com', cree, 'bob@example.com']);
    await avecActeur('carole@example.com', () => ref.delete());
    const j = await journal('tr-c1');
    assert.deepEqual(j.map(e => [e.action, e.par]), [['creation', 'alice@example.com'], ['modification', 'bob@example.com'], ['modification', 'bob@example.com'], ['suppression', 'carole@example.com']]);
    assert.deepEqual(j[1].champs, { city: { avant: 'Lyon', apres: 'Paris' } });
    assert.deepEqual(j[2].champs, { name: { avant: 'Client A', apres: 'Client A2' } });
    assert.ok(j[0].expireAt, 'durée de conservation');
});

test('hors collection sensible : marquage sans journal ; « système » hors requête', async () => {
    const ref = await adminDb.collection('invoices').add({ number: 'TR-1' });
    const d = (await ref.get()).data()!;
    assert.equal(d.createdBy, 'système');
    assert.equal((await journal(ref.id)).length, 0);
});

test('lots et transactions : marqués avec l’auteur, journal après validation', async () => {
    await avecActeur('lot@example.com', async () => {
        const b = adminDb.batch();
        b.set(adminDb.collection('sites').doc('tr-s1'), { name: 'Site 1' });
        b.update(adminDb.collection('clients').doc('tr-absent'), { x: 1 });   // échec du lot : pas de journal
        await assert.rejects(b.commit());
        const b2 = adminDb.batch();
        b2.set(adminDb.collection('sites').doc('tr-s1'), { name: 'Site 1' });
        await b2.commit();
    });
    assert.equal((await adminDb.collection('sites').doc('tr-s1').get()).get('createdBy'), 'lot@example.com');
    assert.deepEqual((await journal('tr-s1')).map(e => e.action), ['creation']);

    await avecActeur('tx@example.com', () => adminDb.runTransaction(async tx => {
        const s = await tx.get(adminDb.collection('sites').doc('tr-s1'));
        tx.update(s.ref, { name: 'Site 1 bis' });
    }));
    const s = (await adminDb.collection('sites').doc('tr-s1').get()).data()!;
    assert.deepEqual([s.createdBy, s.updatedBy, s.name], ['lot@example.com', 'tx@example.com', 'Site 1 bis']);
    const j = await journal('tr-s1');
    assert.deepEqual(j.map(e => [e.action, e.par]), [['creation', 'lot@example.com'], ['modification', 'tx@example.com']]);
});

test('historique : lu par le serveur, du plus récent au plus ancien ; utilisateurs réservés aux administrateurs', async () => {
    const { lire } = await import('../src/services/lectures-admin');
    const u = (isAdmin: boolean) => ({ uid: 'h', email: 'h@example.com', isAdmin, isContratheque: false, isAcheteur: false, profile: { id: 'h', name: 'h', email: 'h@example.com', scope: { companyIds: ['*'], agencyIds: ['*'], sectorIds: ['*'] }, modules: ['clients'] } }) as never;
    const ref = adminDb.collection('clients').doc('tr-h1');
    await avecActeur('a@example.com', () => ref.set({ name: 'H' }));
    await avecActeur('b@example.com', () => ref.update({ name: 'H2' }));
    const h = await lire('historique', { collection: 'clients', id: 'tr-h1' }, u(false)) as { action: string; par: string; expireAt?: unknown }[];
    assert.deepEqual(h.map(e => [e.action, e.par]), [['modification', 'b@example.com'], ['creation', 'a@example.com']]);
    assert.equal(h[0].expireAt, undefined);
    await avecActeur('a@example.com', () => adminDb.collection('users').doc('tr-u1').set({ name: 'U' }));
    assert.equal((await lire('historique', { collection: 'users', id: 'tr-u1' }, u(false)) as unknown[]).length, 0);
    assert.equal((await lire('historique', { collection: 'users', id: 'tr-u1' }, u(true)) as unknown[]).length, 1);
    assert.equal((await lire('historique', { collection: 'invoices', id: 'x' }, u(true)) as unknown[]).length, 0);
});
