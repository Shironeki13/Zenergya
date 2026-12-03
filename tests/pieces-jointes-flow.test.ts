// Pièces jointes aux factures (émulateur) : dépôt, figement à l'émission, fusion, pièce ponctuelle : npm run test:billing
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import { adminBucket, adminDb } from '../src/lib/firebase-admin';
import { deposerPiece, joindrePieces, lirePieceContrat, lirePieceFacture } from '../src/services/pieces-jointes-admin';

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('À lancer via « npm run test:billing » (émulateur requis).');
const pdf = async (pages: number) => { const d = await PDFDocument.create(); for (let i = 0; i < pages; i++) d.addPage(); return d.save(); };
// PNG 1×1 transparent.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const pages = async (b: Uint8Array) => (await PDFDocument.load(b)).getPageCount();

const facture = async (id: string, contractId: string, extra: object = {}) => {
    const path = `archives/pj-co/invoices/2026/${id}.pdf`;
    await adminBucket().file(path).save(Buffer.from(await pdf(1)), { contentType: 'application/pdf' });
    await adminDb.collection('invoices').doc(id).set({
        invoiceNumber: `FA-${id}`, contractId, clientId: 'pj-c', date: '2026-04-02T09:00:00.000Z', status: 'due', periodStartDate: '2026-01-01', periodEndDate: '2026-03-31',
        lineItems: [], subtotal: 0, tax: 0, total: 0, pdf: { path, sha256: 'x', size: 1, generatedAt: '2026-04-02' }, ...extra,
    });
};

let bc: Awaited<ReturnType<typeof deposerPiece>>['piece'];
before(async () => {
    bc = (await deposerPiece('pj-k1', { nom: 'bon de commande.pdf', type: 'application/pdf', octets: await pdf(2) }, 'a@v.fr')).piece;
    const annexe = (await deposerPiece('pj-k1', { nom: 'photo.png', type: 'image/png', octets: PNG }, 'a@v.fr')).piece;
    const pv = (await deposerPiece('pj-k1', { nom: 'pv.pdf', type: 'application/pdf', octets: await pdf(1) }, 'a@v.fr')).piece;
    await adminDb.collection('contracts').doc('pj-k1').set({
        clientId: 'pj-c', chorus: { framework: 'A1', legalCommitments: [{ number: 'EJ-1', startDate: '2026-01-01', endDate: '2026-09-30', piece: bc }] },
        annexesFacture: [{ ...annexe, mode: 'toujours' }, { ...pv, mode: 'prochaine' }],
    });
    await adminDb.collection('contracts').doc('pj-k2').set({ ...(await adminDb.collection('contracts').doc('pj-k1').get()).data(), modePiecesJointes: 'fusionnees' });
});

test('dépôt : PDF conservé (pages, empreinte), image convertie en PDF ; formats et tailles refusés', async () => {
    assert.equal(bc.pages, 2);
    assert.match(bc.path, /^contracts\/pj-k1\/pieces-factures\/\d+-bon_de_commande\.pdf$/);
    assert.equal((await lirePieceContrat('pj-k1', bc.path)).length, bc.taille);
    await assert.rejects(lirePieceContrat('pj-k2', bc.path), /Pièce inconnue/);
    const img = (await adminDb.collection('contracts').doc('pj-k1').get()).get('annexesFacture')[0];
    assert.equal(img.nom, 'photo.pdf');
    assert.equal(await pages(await lirePieceContrat('pj-k1', img.path)), 1);
    await assert.rejects(deposerPiece('pj-k1', { nom: 'a.docx', type: 'application/msword', octets: new Uint8Array(10) }, 'a'), /PDF, PNG ou JPEG/);
    await assert.rejects(deposerPiece('pj-k1', { nom: 'a.pdf', type: 'application/pdf', octets: new Uint8Array(10) }, 'a'), /PDF illisible/);
    const gros = await PDFDocument.create(); gros.addPage(); await gros.attach(randomBytes(4.5 * 1024 * 1024), 'bruit.bin');
    const r = await deposerPiece('pj-k1', { nom: 'gros.pdf', type: 'application/pdf', octets: await gros.save() }, 'a');
    assert.match(r.alerte ?? '', /au-delà des 4 Mo/);
});

test('émission : pièces figées à côté du PDF archivé, pièce ponctuelle consommée, idempotent', async () => {
    await facture('pj-f1', 'pj-k1');
    const figees = await joindrePieces('pj-f1');
    assert.deepEqual(figees.map(p => `${p.origine}:${p.nom}`), ['engagement:bon de commande.pdf', 'contrat:photo.pdf', 'ponctuelle:pv.pdf']);
    assert.equal(figees[0].path, 'archives/pj-co/invoices/2026/pj-f1_PJ1_bon_de_commande.pdf');
    const inv = (await adminDb.collection('invoices').doc('pj-f1').get()).data()!;
    assert.equal(inv.piecesJointes.length, 3);
    assert.equal(inv.pdfFusionne, undefined);
    const pv = (await adminDb.collection('contracts').doc('pj-k1').get()).get('annexesFacture')[1];
    assert.equal(pv.utiliseePar.numero, 'FA-pj-f1');
    const { buffer, filename } = await lirePieceFacture('pj-f1', 0);
    assert.equal(await pages(buffer), 2);
    assert.equal(filename, 'FA-pj-f1_PJ1_bon_de_commande.pdf');
    assert.equal((await joindrePieces('pj-f1')).length, 3);
    // Facture suivante : la pièce ponctuelle n'est plus jointe.
    await facture('pj-f2', 'pj-k1');
    assert.deepEqual((await joindrePieces('pj-f2')).map(p => p.origine), ['engagement', 'contrat']);
});

test('mode fusionné : PDF complet (facture puis pièces) ; proforma ignoré ; pièce altérée refusée', async () => {
    await facture('pj-f3', 'pj-k2');
    await joindrePieces('pj-f3');
    const { buffer } = await lirePieceFacture('pj-f3', 'fusion');
    assert.equal(await pages(buffer), 1 + 2 + 1 + 1);
    await facture('pj-pro', 'pj-k2', { status: 'proforma' });
    assert.deepEqual(await joindrePieces('pj-pro'), []);
    await adminBucket().file(bc.path).save(Buffer.from(await pdf(3)));
    await facture('pj-f4', 'pj-k1');
    await assert.rejects(joindrePieces('pj-f4'), /modifiée depuis son dépôt/);
});

test('fiche de révision générée : jointe en premier si une ligne est révisée, et à la demande', async () => {
    const { annexeGenereeFacture } = await import('../src/services/pieces-jointes-admin');
    const ficheRevisionFacture = (id: string) => annexeGenereeFacture(id, 'revision');
    await adminDb.collection('revisionRules').doc('pj-r').set({ code: 'PJ-R', name: 'Règle PJ', type: 'PONDERE_A_B', paramA: 0.15, paramB: 1, nbMonths: 1, decimals: 3, rounding: 'up', indices: [{ indexId: 'pj-ims', coefficient: 0.85 }] });
    await adminDb.collection('indices').doc('pj-ims').set({ code: 'PJ-IMS', label: 'IMS', unit: '', active: true });
    await adminDb.collection('contracts').doc('pj-k3').set({ clientId: 'pj-c', contractNumber: 'CTR-PJ-3', annexesGenerees: { revision: true } });
    const revision = { date: '2026-01-01', coefficient: 1.043, rule: 'PJ-R', indices: [{ code: 'PJ-IMS', periods: ['2025-12'], value: 105, base: 100, basePeriod: '2024-12' }] };
    await adminDb.collection('companies').doc('pj-co').set({ name: 'Société PJ', code: 'PJ' });
    await facture('pj-f5', 'pj-k3', { clientName: 'Ville', companyId: 'pj-co', lineItems: [{ description: 'P2', quantity: 1, unitPrice: 1043, total: 1043, activityCode: 'P2', baseAmount: 1000, revision }] });
    const [fiche] = await joindrePieces('pj-f5');
    assert.deepEqual([fiche.origine, fiche.nom, fiche.path], ['generee', 'Fiche de révision.pdf', 'archives/pj-co/invoices/2026/pj-f5_PJ1_Fiche_de_revision.pdf']);
    assert.equal(fiche.pages, 1);
    assert.equal((await lirePieceFacture('pj-f5', 0)).buffer.length, fiche.taille);
    assert.ok((await ficheRevisionFacture('pj-f5')).buffer.length > 1000);
    // Sans ligne révisée : rien de généré.
    await facture('pj-f6', 'pj-k3', { lineItems: [{ description: 'P2', quantity: 1, unitPrice: 10, total: 10, activityCode: 'P2' }] });
    assert.deepEqual(await joindrePieces('pj-f6'), []);
    await assert.rejects(ficheRevisionFacture('pj-f6'), /Pas de révision/);
});

test('récapitulatif par site : joint avant la fiche de révision ; suivi du bon de commande ; à la demande', async () => {
    const { annexeGenereeFacture } = await import('../src/services/pieces-jointes-admin');
    await adminDb.collection('sites').doc('pj-s1').set({ name: 'POLICE MUNICIPALE', siteNumber: '506293', contractId: 'pj-k4' });
    await adminDb.collection('services').doc('pj-svc1').set({ siteId: 'pj-s1', contractId: 'pj-k4', activityId: 'p2', price: 7804.85 });
    await adminDb.collection('contracts').doc('pj-k4').set({ clientId: 'pj-c', contractNumber: 'CTR-PJ-4', annexesGenerees: { recapSites: true, revision: true },
        chorus: { framework: 'A1', marketNumber: '2023-10357', legalCommitments: [{ number: '645290', startDate: '2026-01-01', endDate: '2026-09-30' }] } });
    const revision = { date: '2025-10-01', coefficient: 1.057, rule: 'PJ-R', indices: [{ code: 'PJ-IMS', periods: ['2025-06'], value: 105, base: 100, basePeriod: '2024-06' }] };
    await facture('pj-f7', 'pj-k4', { companyId: 'pj-co', clientName: 'Ville', lineItems: [{ description: 'P2', quantity: 1, unitPrice: 2062.43, total: 2062.43, activityCode: 'P2', siteId: 'pj-s1', serviceId: 'pj-svc1', vatRate: 20, baseAmount: 1951.21, periodStartDate: '2026-01-01', periodEndDate: '2026-03-31', revision }] });
    const figees = await joindrePieces('pj-f7');
    assert.deepEqual(figees.map(p => `${p.origine}:${p.source}`), ['generee:recap-sites', 'generee:revision']);
    assert.equal(figees[0].path, 'archives/pj-co/invoices/2026/pj-f7_PJ1_Recapitulatif_par_site.pdf');
    assert.ok((await annexeGenereeFacture('pj-f7', 'recap')).buffer.length > 1000);
});
