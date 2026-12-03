// Export comptable (émulateur) : pièces de la période, lot, marquage, re-téléchargement, annulation : npm run test:billing
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '../src/lib/firebase-admin';
import type { SessionUser } from '../src/lib/auth/server';
import { profilParDefaut } from '../src/lib/comptabilite/export';
import { annulerLot, enregistrerProfil, exporter, fichierDuLot, listerLots, preparerExport } from '../src/services/export-comptable-admin';

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('À lancer via « npm run test:billing » (émulateur requis).');
const set = (c: string, id: string, data: object) => adminDb.collection(c).doc(id).set(data);
const u = (id: string, agencyIds: string[], isAdmin = false): SessionUser =>
    ({ uid: id, email: `${id}@v.fr`, isAdmin, isContratheque: false, isAcheteur: false, profile: { id, name: id, email: `${id}@v.fr`, scope: { companyIds: ['*'], agencyIds, sectorIds: ['*'] }, modules: ['facturation'] } as never });
const compta = u('xc-compta', ['*']), lyon = u('xc-lyon', ['xc-ag-l']), admin = u('xc-adm', [], true);
const ligne = (montant: number, activityCode: string) => ({ description: activityCode, quantity: 1, unitPrice: montant, total: montant, activityCode, analytique: { code: `CTN09901-${activityCode}`, axes: {} } });
let profilId = '';
const sel = () => ({ profilId, du: '2026-03-01', au: '2026-03-31', companyId: 'xc-co' });

before(async () => {
    await set('companies', 'xc-co', { name: 'Société XC', code: 'XC' });
    await set('clients', 'xc-c1', { name: 'Client Lyon', externalCode: 'CLI-09901', companyId: 'xc-co', agencyId: 'xc-ag-l', sectorId: 's' });
    await set('clients', 'xc-c2', { name: 'Client Paris', externalCode: 'CLI-09902', companyId: 'xc-co', agencyId: 'xc-ag-p', sectorId: 's' });
    await set('contracts', 'xc-k1', { contractNumber: 'CTN-09901', clientId: 'xc-c1', companyId: 'xc-co' });
    const facture = (id: string, numero: string, clientId: string, date: Date, extra: object = {}) => set('invoices', id, {
        invoiceNumber: numero, clientId, clientName: clientId, contractId: 'xc-k1', companyId: 'xc-co', date: Timestamp.fromDate(date), dueDate: '2026-04-30', status: 'due',
        lineItems: [ligne(1000, 'P1'), ligne(500, 'P2')], subtotal: 1500, tax: 155, total: 1655, vatBreakdown: [{ rate: 5.5, base: 1000, amount: 55 }, { rate: 20, base: 500, amount: 100 }], ...extra,
    });
    await facture('xc-f1', 'FA-XC-001', 'xc-c1', new Date('2026-03-10T10:00:00Z'));
    await facture('xc-f2', 'FA-XC-002', 'xc-c2', new Date('2026-03-31T22:30:00Z'));   // 1er avril à Paris : hors période
    await facture('xc-f3', 'FA-XC-003', 'xc-c2', new Date('2026-03-20T10:00:00Z'));
    await facture('xc-pro', '', 'xc-c1', new Date('2026-03-12T10:00:00Z'), { invoiceNumber: undefined, proformaNumber: 'PRO-1', status: 'proforma' });
    await set('creditNotes', 'xc-a1', {
        creditNoteNumber: 'AV-XC-001', originalInvoiceIds: ['xc-f3'], clientId: 'xc-c2', clientName: 'Client Paris', contractId: 'xc-k1', companyId: 'xc-co', date: '2026-03-25T09:00:00.000Z', status: 'finalized',
        lineItems: [ligne(-1000, 'P1'), ligne(-500, 'P2')], subtotal: -1500, tax: -155, total: -1655, vatBreakdown: [{ rate: 5.5, base: -1000, amount: -55 }, { rate: 20, base: -500, amount: -100 }],
    });
    profilId = (await enregistrerProfil({ ...profilParDefaut(), nom: 'Test XC', companyIds: ['xc-co'] })).id;
});

test('préparation : factures émises et avoirs de la période (jour de Paris), sans proforma ; périmètre de l\'utilisateur', async () => {
    const p = await preparerExport(sel(), compta);
    assert.deepEqual(p.aExporter.map(l => l.numero), ['FA-XC-001', 'FA-XC-003', 'AV-XC-001']);
    assert.equal(p.anomalies, 0);
    assert.equal(p.totaux.debit, p.totaux.credit);
    assert.equal(p.totaux.ttc, 1655);
    assert.deepEqual((await preparerExport(sel(), lyon)).aExporter.map(l => l.numero), ['FA-XC-001']);
    await assert.rejects(enregistrerProfil({ ...profilParDefaut(), nom: '' }), /Nom du profil obligatoire/);
});

test('export : lot numéroté, pièces marquées, plus proposées ; fichier archivé et re-téléchargeable à l\'identique', async () => {
    const { lot, fichier } = await exporter(sel(), compta);
    assert.match(lot.numero, /^EXC-\d{4}-\d{4}$/);
    assert.equal(lot.pieces.length, 3);
    const f1 = (await adminDb.collection('invoices').doc('xc-f1').get()).get('comptabilite');
    assert.deepEqual([f1.lotNumero, f1.par], [lot.numero, 'xc-compta@v.fr']);
    assert.equal((await adminDb.collection('creditNotes').doc('xc-a1').get()).get('comptabilite.lotId'), lot.id);
    const texte = Buffer.from(fichier.base64, 'base64').toString('utf8');
    assert.match(texte, /^﻿Journal;Date;Pièce/);
    assert.match(texte, /VE;25\/03\/2026;AV-XC-001;411000;CLI-09902;Avoir AV-XC-001 Client Paris;;1655,00/);
    assert.equal(fichier.nom, `VENTES_XC_2026-03-01_2026-03-31_${lot.numero}.csv`);
    const p = await preparerExport(sel(), compta);
    assert.deepEqual([p.aExporter.length, p.dejaExportees.length], [0, 3]);
    await assert.rejects(exporter(sel(), compta), /Aucune pièce à exporter/);
    const re = await fichierDuLot(lot.id, compta);
    const empreinte = createHash('sha256').update(Buffer.from(re.base64, 'base64')).digest('hex');
    assert.equal(empreinte, (await adminDb.collection('exportsComptables').doc(lot.id).get()).get('fichier.sha256'));
    assert.ok((await listerLots(compta)).some(l => l.id === lot.id));
});

test('annulation : administrateurs seulement, motif obligatoire ; pièces de nouveau exportables, annulation gardée', async () => {
    const lot = (await listerLots(admin)).find(l => l.statut === 'exporte' && l.profilId === profilId)!;
    await assert.rejects(annulerLot(lot.id, 'erreur', compta), /Réservé aux administrateurs/);
    await assert.rejects(annulerLot(lot.id, ' ', admin), /Motif/);
    await annulerLot(lot.id, 'Fichier rejeté par l\'outil comptable', admin);
    const f1 = (await adminDb.collection('invoices').doc('xc-f1').get()).data()!;
    assert.equal(f1.comptabilite, undefined);
    assert.deepEqual([f1.comptabiliteAnnulations[0].lotNumero, f1.comptabiliteAnnulations[0].annulePar], [lot.numero, 'xc-adm@v.fr']);
    assert.equal((await adminDb.collection('exportsComptables').doc(lot.id).get()).get('statut'), 'annule');
    await assert.rejects(annulerLot(lot.id, 'encore', admin), /Seul un lot exporté/);
    const second = await exporter(sel(), compta);
    assert.notEqual(second.lot.numero, lot.numero);
    assert.equal(second.lot.pieces.length, 3);
});

test('anomalie : export bloqué (compte de produit manquant), rien n\'est marqué', async () => {
    await set('invoices', 'xc-f4', {
        invoiceNumber: 'FA-XC-004', clientId: 'xc-c1', clientName: 'Client Lyon', contractId: 'xc-k1', companyId: 'xc-co', date: '2026-03-15T10:00:00.000Z', status: 'due',
        lineItems: [ligne(100, 'P3')], subtotal: 100, tax: 20, total: 120, vatBreakdown: [{ rate: 20, base: 100, amount: 20 }],
    });
    const strict = await enregistrerProfil({ ...profilParDefaut(), nom: 'Strict XC', companyIds: ['xc-co'], comptes: { ...profilParDefaut().comptes, produitDefaut: '', produits: { P1: '706100', P2: '706200' } } });
    const s2 = { ...sel(), profilId: strict.id };
    const p = await preparerExport(s2, compta);
    assert.deepEqual(p.aExporter.map(l => [l.numero, l.anomalies]), [['FA-XC-004', ['compte de produit manquant (activité P3)']]]);
    await assert.rejects(exporter(s2, compta), /1 pièce\(s\) en anomalie/);
    assert.equal((await adminDb.collection('invoices').doc('xc-f4').get()).get('comptabilite'), undefined);
});
