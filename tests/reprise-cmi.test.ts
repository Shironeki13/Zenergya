import test from 'node:test';
import assert from 'node:assert/strict';
import { lienRepare, numeroLot, numeroMarche, reprendre, tvaDepuisTaux, type Correspondances, type LigneCMI } from '../scripts/reprise-cmi/logique';

const corr: Correspondances = {
    societe: 'VEF', agence: 'Marseille', secteur: 'Nord', responsableFacturation: 'adv@v.fr', conditionsPaiement: { 206: '45FDM' }, tva: { 20: 'TVA20', 10: 'TVA10', '5,5': 'TVA5,5' },
    termes: { echu: 'Terme échu', echoir: 'À échoir' }, periodicites: { M: 'Mensuel', T: 'Trimestriel', S: 'Semestriel', A: 'Annuel' }, activites: { P2: 'P2', P3: 'P3', '3R': 'P3R' },
};
const ligne = (p: Partial<LigneCMI>): LigneCMI => ({
    numeroClient: '100', raisonSociale: 'BAT A', contrat: '4401', activite: 'P2', terme: 'Echu', periodicite: 'T', dateMes: '1/7/2023', dateFin: '30/6/2029', prochaineFacture: '1/1/2027',
    etat: 'Actif', libelle: 'CLIENT X - LOT 1', montantAnnuel: 10857.6, montantBase: 10000, augmentation: 8.576, eotp: '68W2/V000001-1-001-02', payeur: '9', raisonSocialePayeur: 'CLIENT X',
    descriptif: 'P2 - CPI - Marché n° 2023-042 - LOT 1', reglement: '206', libelleReglement: 'VIREMENT 45 JOURS FIN DE MOIS', agence: 'D3', ...p,
});

test('lots, marchés, TVA constatée et liens réparés', () => {
    assert.deepEqual([numeroLot('13 HABITAT - LOT 4'), numeroLot('LOT 1 TECHNOPOLE'), numeroLot('Résidence')], ['4', '1', null]);
    assert.deepEqual([numeroMarche('P2 - CPI - Marché n° 2023-045 - LOT 4'), numeroMarche('P3R Marché n°2023-042   LOT 1'), numeroMarche('P2')], ['2023-045', '2023-042', null]);
    assert.deepEqual(tvaDepuisTaux(20, corr.tva), { tva: 'TVA20' });
    assert.deepEqual(tvaDepuisTaux(5.5, corr.tva), { tva: 'TVA5,5' });
    assert.deepEqual(tvaDepuisTaux(12, corr.tva).ventilation, 'TVA10=80 (logements); TVA20=20');
    assert.deepEqual(tvaDepuisTaux(10.7, corr.tva).ventilation, 'TVA10=93 (logements); TVA20=7');
    assert.match(tvaDepuisTaux(null, corr.tva).remarque!, /inconnu/);
    assert.match(tvaDepuisTaux(8, corr.tva).remarque!, /non reconnu/);
    assert.equal(lienRepare('https://drivegooglecom/open?id=1ab'), 'https://drive.google.com/open?id=1ab');
});

test('un contrat par lot, sites et prestations ; début au lendemain du facturé ; écartés et constats', () => {
    const r = reprendre({
        payeur: '9', nomClient: 'CLIENT X', correspondances: corr,
        lignes: [
            ligne({}), ligne({ numeroClient: '101', raisonSociale: 'BAT B', contrat: '4402', dateFin: '' }),
            ligne({ numeroClient: '199', raisonSociale: 'LOT 1', contrat: '4482', activite: 'P3', montantAnnuel: 2000, montantBase: 2000 }),
            ligne({ contrat: '4014', activite: '1C', periodicite: 'M', montantAnnuel: 50000 }),
            ligne({ contrat: '4999', etat: 'Terminé' }),
            ligne({ numeroClient: '300', contrat: '7000', payeur: '8', raisonSocialePayeur: 'AUTRE', libelle: 'AUTRE - LOT 1' }),
            ligne({ numeroClient: '102', raisonSociale: 'BAT C', contrat: '4403', payeur: '7', periodicite: 'B' }),
        ],
        clients: [{ numero: '9', raisonSociale: 'CLIENT X', adresse: '1 rue A', codePostal: '13001', ville: 'Marseille', siret: '78285569600020', mail: '', payeur: '', famille: 'DC' }, { numero: '100', raisonSociale: 'BAT A', adresse: '2 rue B', codePostal: '13002', ville: 'Marseille', siret: '', mail: '', payeur: '9', famille: '' }],
        contratheque: [{ client: 'CLIENT X', localite: 'LOT 1 NORD', type: 'BASE MARCHE', statut: 'Actif', prive: 'Privé', typologie: 'Bailleur social', representePar: '', debut: '19/06/2023', fin: '18/06/2029', reconduction: 'NON', tacite: 'NON', montantP1: 0, montantP2: 30000, montantP3: 2000, montantP3R: 0, mailFacturation: 'xx', mailTechnique: '', documents: [{ nom: 'CCAP', lien: 'https://drive.google.com/x' }] }],
        factures: [{ contrat: '004401', activite: 'P2', factureJusquAu: '2026-09-30', tauxTva: 12 }, { contrat: '4402', activite: 'P2', factureJusquAu: '2026-09-30', tauxTva: 20 }, { contrat: '4482', activite: 'P3', factureJusquAu: '2023-12-31', tauxTva: 12 }],
    });
    assert.deepEqual([r.resume.lots, r.resume.sites, r.resume.prestations], [1, 4, 4]);
    assert.deepEqual(r.resume.ecartees.map(e => e.activite), ['1C']);
    const k = r.tables.contrats[0];
    assert.deepEqual([k.externalRef, k.label, k.startDate, k.endDate, k.activities, k.baseAmountP2, k.billingSchedule, k.client], ['68W2/V000001-1-001', 'LOT 1 NORD — Marché n° 2023-042', '2023-07-01', '2029-06-30', 'P2; P3', '30000', 'Trimestriel', 'CMI-9']);
    assert.deepEqual(r.tables.sites.map(s => [s.externalRef, s.name]), [['CMI-100', 'BAT A'], ['CMI-101', 'BAT B'], ['CMI-199', 'LOT 1 NORD — ensemble du lot'], ['CMI-102', 'BAT C']]);
    const p = Object.fromEntries(r.tables.prestations.map(x => [x.externalRef, x]));
    assert.deepEqual([p['CMI-4401'].startDate, p['CMI-4401'].vatSplit, p['CMI-4401'].price, p['CMI-4401'].term], ['2026-10-01', 'TVA10=80 (logements); TVA20=20', '10857,6', 'Terme échu']);
    assert.deepEqual([p['CMI-4402'].vatRate, p['CMI-4482'].startDate, p['CMI-4403'].startDate, p['CMI-4403'].schedule], ['TVA20', '2024-01-01', '2027-01-01', '']);
    // Analytique : racine eOTP sur le contrat, eOTP de chaque activité sur sa prestation (pas par site).
    assert.deepEqual([k.analyticExternal, k.analyticActivites, p['CMI-4401'].analyticExternal], ['68W2/V000001-1-001', 'P2 = 68W2/V000001-1-001-02 | P3 = 68W2/V000001-1-001-02', undefined]);
    const t = r.constats.map(c => `${c.niveau}|${c.objet}|${c.texte}`).join('\n');
    assert.match(t, /bloquant\|Prestation P2 — BAT C \(CMI 4403\)\|Périodicité CMI « B » non gérée/);
    assert.match(t, /attention\|Prestation P3 — LOT 1 \(CMI 4482\)\|Dernière période facturée terminée le 2023-12-31/);
    assert.match(t, /attention\|Prestation P2 — BAT C \(CMI 4403\)\|Aucune facture trouvée/);
    assert.match(t, /attention\|Contrat LOT 1 NORD\|Dates différentes/);
    assert.match(t, /attention\|Site LOT 1\|Site technique du lot/);
    assert.match(t, /attention\|Adresses des sites\|3 site\(s\) sans adresse postale/);
    assert.match(t, /bloquant\|Contacts\|Aucun e-mail de contact de facturation/);
    assert.match(t, /attention\|Client\|Bailleur social noté « Privé »|info\|Client\|Lignes actives au n° de payeur 7/);
    assert.match(t, /info\|Documents LOT 1 NORD\|CCAP : https:\/\/drive.google.com\/x/);
    assert.ok(!r.tables.prestations.some(x => x.externalRef === 'CMI-7000' || x.externalRef === 'CMI-4999'), 'autre client et ligne terminée écartés');
});

test('type de client et typologie des correspondances prioritaires sur la contrathèque', () => {
    const r = reprendre({
        payeur: '9', nomClient: 'CLIENT HABITAT', correspondances: { ...corr, typeClient: 'Public', typologie: 'Copropriété' },
        lignes: [ligne({ raisonSocialePayeur: 'CLIENT HABITAT' })],
        clients: [{ numero: '9', raisonSociale: 'CLIENT HABITAT', adresse: '1 rue A', codePostal: '13001', ville: 'Marseille', siret: '78285569600020', mail: '', payeur: '', famille: '' }],
        contratheque: [{ client: 'CLIENT HABITAT', localite: 'LOT 1 NORD', type: 'BASE MARCHE', statut: 'Actif', prive: 'Privé', typologie: 'Bailleur social', representePar: '', debut: '', fin: '', reconduction: 'NON', tacite: 'NON', montantP1: 0, montantP2: 0, montantP3: 0, montantP3R: 0, mailFacturation: '', mailTechnique: '', documents: [] }],
        factures: [],
    });
    const c = r.tables.clients[0];
    assert.deepEqual([c.clientType, c.typology, r.tables.contrats[0].marketType], ['Public', 'Copropriété', 'Public']);
    const t = r.constats.map(x => `${x.niveau}|${x.texte}`).join('\n');
    assert.match(t, /info\|Type de client repris « Public » \(correspondances\) au lieu de « Privé »/);
    assert.doesNotMatch(t, /Bailleur social noté « Privé »/);
});

test('révision par activité : posée sur le contrat (I0 par code et mois), héritée par les prestations ; constat adapté', () => {
    const r = reprendre({
        payeur: '9', nomClient: 'CLIENT X', correspondances: { ...corr, revisions: { P2: { regle: 'P2-ICHT', indicesBase: 'ICHT-TS@2022-10', anniversaire: '01/01', depuisBase: true } } },
        lignes: [ligne({}), ligne({ numeroClient: '199', raisonSociale: 'LOT 1', contrat: '4482', activite: 'P3', montantAnnuel: 2000, montantBase: 1900 })],
        clients: [{ numero: '9', raisonSociale: 'CLIENT X', adresse: '1 rue A', codePostal: '13001', ville: 'Marseille', siret: '78285569600020', mail: '', payeur: '', famille: '' }],
        contratheque: [], factures: [],
    });
    assert.equal(r.tables.contrats[0].revisions, 'P2 = P2-ICHT, ICHT-TS@2022-10, 01/01, 12');
    const p = Object.fromEntries(r.tables.prestations.map(x => [x.activity, x]));
    assert.equal(p.P2.revisionRule, undefined);
    assert.equal(p.P3.price, '2000');
    const t = r.constats.map(x => `${x.niveau}|${x.objet}|${x.texte}`).join('\n');
    assert.match(t, /info\|Révision des prix\|P2 : règle P2-ICHT/);
    assert.match(t, /attention\|Révision des prix\|P3 : CMI ne contient ni formule/);
});
