// Contrathèque : arborescence, état des contrats, documents classés par typologie (calcul pur) : npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arborescence, classerDocuments, etatContrat, jour } from '../src/lib/contrats/contratheque';

const AUJ = '2026-12-01';

test('état d\'un contrat : résilié, terminé (statut ou fin passée), en validation, actif', () => {
    assert.equal(etatContrat({ id: 'a', clientId: 'c', status: 'Résilié' }, AUJ), 'resilie');
    assert.equal(etatContrat({ id: 'a', clientId: 'c', status: 'Terminé' }, AUJ), 'termine');
    assert.equal(etatContrat({ id: 'a', clientId: 'c', status: 'Actif', endDate: '2026-06-30' }, AUJ), 'termine');
    assert.equal(etatContrat({ id: 'a', clientId: 'c', status: 'Actif', endDate: { seconds: Date.parse('2029-06-30') / 1000 } }, AUJ), 'actif');
    assert.equal(etatContrat({ id: 'a', clientId: 'c', status: 'Actif', validationStatus: 'pending_validation' }, AUJ), 'validation');
    assert.equal(etatContrat({ id: 'a', clientId: 'c', status: 'Brouillon' }, AUJ), 'validation');
});

test('arborescence : société › agence › secteur › clients, états comptés, sans rattachement en dernier, recherche', () => {
    const ref = {
        companies: [{ id: 'z', name: 'Zenergya' }], agencies: [{ id: 'm', name: 'Marseille' }, { id: 'l', name: 'Lyon' }],
        sectors: [{ id: 'mh', name: 'Habitat' }, { id: 'ln', name: 'Lyon Nord' }],
    };
    const clients = [
        { id: 'c1', name: '13 HABITAT', companyId: 'z', agencyId: 'm', sectorId: 'mh' },
        { id: 'c2', name: 'Copro Alpha', companyId: 'z', agencyId: 'l', sectorId: 'ln' },
        { id: 'c3', name: 'Orphelin' },
    ];
    const contrats = [
        { id: 'k1', clientId: 'c1', status: 'Actif', endDate: '2029-06-30' }, { id: 'k2', clientId: 'c1', status: 'Actif', endDate: '2029-06-30' },
        { id: 'k3', clientId: 'c1', status: 'Résilié' }, { id: 'k4', clientId: 'c2', status: 'Terminé' },
    ];
    const a = arborescence(ref, clients, contrats, AUJ);
    assert.deepEqual(a.map(s => s.nom), ['Zenergya', 'Sans société']);
    assert.deepEqual(a[0].agences.map(x => x.nom), ['Lyon', 'Marseille']);
    const h = a[0].agences[1].secteurs[0];
    assert.deepEqual([h.nom, h.clients[0].nom, h.clients[0].etats], ['Habitat', '13 HABITAT', { actif: 2, validation: 0, termine: 0, resilie: 1 }]);
    assert.deepEqual([a[1].agences[0].nom, a[1].agences[0].secteurs[0].nom], ['Sans agence', 'Sans secteur']);
    // Recherche : sur le client ou sa branche (« marseille » garde 13 HABITAT seulement).
    assert.deepEqual(arborescence(ref, clients, contrats, AUJ, 'marseille').flatMap(s => s.agences.flatMap(x => x.secteurs.flatMap(y => y.clients.map(z => z.nom)))), ['13 HABITAT']);
    assert.deepEqual(arborescence(ref, clients, contrats, AUJ, 'alpha nord')[0].agences.map(x => x.nom), ['Lyon']);
});

test('documents classés par typologie : base marché, avenants et OS, reconductions, résiliations, syndic, BE, annexes', () => {
    const r = classerDocuments({
        documents: [{ name: 'CCAP', type: 'CCAP', url: 'https://d/ccap' }, { name: 'AE.pdf', type: 'Acte d\'engagement', url: 'https://d/ae' }], validationStatus: 'validated',
        annexes: [{ id: 'x1', nom: 'Inventaire', categorie: 'Inventaire', url: 'https://d/inv', ajouteLe: '2026-11-30T10:00:00Z', ajoutePar: 'admin@example.com' }],
    }, {
        amendments: [
            { id: 'a1', effectiveDate: '2024-01-01', description: 'Ajout chaufferie', impactP2: 450, validationStatus: 'validated', documentUrl: 'https://d/a1' },
            { id: 'a2', effectiveDate: '2025-05-01', description: 'Avenant 2', validationStatus: 'pending_validation' },
            { id: 'o1', nature: 'os', effectiveDate: '2025-02-01', description: 'Circulateur', validationStatus: 'refused' },
        ],
        renewals: [{ id: 'r1', effectiveDate: '2029-07-01', duration: '1 an', newEndDate: '2030-06-30' }],
        terminations: [{ id: 't1', effectiveDate: '2030-06-30', reason: 'Fin de marché' }],
        trusteeChanges: [{ id: 's1', effectiveDate: '2027-01-01', currentRepresentative: 'Cabinet A', newRepresentative: 'Cabinet B' }],
        beChanges: [{ id: 'b1', effectiveDate: '2026-12-01', newBe: 'BE Fluides' }],
    });
    assert.deepEqual(r.base.map(d => [d.titre, d.etat]), [['CCAP', 'valide'], ['Acte d\'engagement — AE.pdf', 'valide']]);
    assert.deepEqual(r.avenant.map(d => [d.id, d.etat, d.resume]), [['avenant:a2', 'attente', 'Avenant 2'], ['avenant:a1', 'valide', 'Ajout chaufferie · P2 +450 € HT/an']]);
    assert.deepEqual(r.os.map(d => [d.titre, d.etat]), [['Ordre de service', 'refuse']]);
    assert.equal(r.reconduction[0].resume, 'pour 1 an · jusqu\'au 30/06/2030');
    assert.equal(r.resiliation[0].resume, 'Fin de marché · effet le 30/06/2030');
    assert.equal(r.syndic[0].resume, 'Cabinet A → Cabinet B');
    assert.equal(r.be[0].resume, 'BE Fluides');
    assert.deepEqual([r.annexe[0].titre, r.annexe[0].annexeId, r.annexe[0].date, r.annexe[0].resume], ['Inventaire', 'x1', '2026-11-30', 'Inventaire · ajoutée par admin@example.com']);
});

test('jour à Paris d\'une date stockée : ISO avec heure (minuit à Paris), { seconds }, jour simple', () => {
    assert.equal(jour('2023-06-30T22:00:00.000Z'), '2023-07-01');
    assert.equal(jour({ seconds: Date.parse('2023-06-30T22:00:00Z') / 1000, nanoseconds: 0 }), '2023-07-01');
    assert.equal(jour('2029-06-30'), '2029-06-30');
    assert.equal(jour(null), null);
});
