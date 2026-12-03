// Export comptable (logique pure) : écritures, anomalies, fichier, encodage : npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    PIECE_EXEMPLE, anomaliesPiece, controlerProfil, ecrituresDePiece, encoder, formaterDate, genererFichier, nomFichier, profilParDefaut,
    type PieceComptable, type ProfilExportComptable,
} from '../src/lib/comptabilite/export';

const profil = (x: Partial<ProfilExportComptable> = {}): ProfilExportComptable => ({ ...profilParDefaut(), id: 'p', ...x });
const somme = (l: { montant: number }[]) => Math.round(l.reduce((a, e) => a + e.montant, 0) * 100) / 100;

test('facture : client au débit (TTC), produits et TVA au crédit, équilibrée ; comptes par activité et par taux', () => {
    const p = profil({ comptes: { ...profilParDefaut().comptes, produits: { P1: '706100' }, tva: { '5.5': '445711' } } });
    const e = ecrituresDePiece(p, PIECE_EXEMPLE);
    assert.deepEqual(e.map(x => [x.nature, x.compte, x.montant]), [
        ['client', '411000', 1655], ['produit', '706100', -1000], ['produit', '706000', -500], ['tva', '445711', -55], ['tva', '445710', -100],
    ]);
    assert.equal(somme(e), 0);
    assert.equal(e[0].auxiliaire, 'CLI-00042');
    assert.deepEqual(e.map(x => x.numeroLigne), [1, 2, 3, 4, 5]);
    assert.deepEqual(anomaliesPiece(p, PIECE_EXEMPLE), []);
});

test('avoir (montants négatifs) : écritures inverses ; regroupement par compte ; arrondi des lignes reporté', () => {
    const avoir: PieceComptable = { ...PIECE_EXEMPLE, type: 'avoir', numero: 'AV-1', ht: -1500, tva: -155, ttc: -1655, lignes: PIECE_EXEMPLE.lignes.map(l => ({ ...l, montant: -l.montant })), ventilationTva: PIECE_EXEMPLE.ventilationTva.map(v => ({ ...v, montant: -v.montant })) };
    const e = ecrituresDePiece(profil({ regroupement: 'compte' }), avoir);
    assert.deepEqual(e.map(x => [x.nature, x.montant]), [['client', -1655], ['produit', 1500], ['tva', 55], ['tva', 100]]);
    // HT de la pièce arrondi différemment de la somme des lignes : le produit absorbe le centime.
    const arrondi: PieceComptable = { ...PIECE_EXEMPLE, ht: 1500.01, ttc: 1655.01 };
    assert.equal(somme(ecrituresDePiece(profil(), arrondi)), 0);
});

test('anomalies : compte manquant, code client manquant, analytique exigée, déséquilibre', () => {
    const p = profil({ comptes: { ...profilParDefaut().comptes, produitDefaut: '', tvaDefaut: '' }, analytiqueObligatoire: true });
    const sansCode: PieceComptable = { ...PIECE_EXEMPLE, codeClient: undefined, lignes: [{ ...PIECE_EXEMPLE.lignes[0], analytique: undefined }, PIECE_EXEMPLE.lignes[1]] };
    const a = anomaliesPiece(p, sansCode);
    assert.ok(a.includes('compte de produit manquant (activité P1)'), a.join());
    assert.ok(a.includes('compte de TVA manquant (taux 5.5 %)'));
    assert.ok(a.includes('code client manquant (compte auxiliaire)'));
    assert.ok(a.includes('analytique manquante sur une ligne de produit'));
    assert.ok(anomaliesPiece(profil(), { ...PIECE_EXEMPLE, ttc: 1700 }).some(x => /déséquilibrées/.test(x)));
});

test('fichier délimité : en-tête, débit / crédit, dates, décimales ; une ligne par pièce', () => {
    const p = profil();
    const lignes = genererFichier(p, [PIECE_EXEMPLE], { lot: 'EXC-2026-0001' }).split('\r\n');
    assert.equal(lignes[0], 'Journal;Date;Pièce;Compte;Auxiliaire;Libellé;Débit;Crédit;Analytique;Échéance');
    assert.equal(lignes[1], 'VE;31/01/2026;FA-2026-000123;411000;CLI-00042;Facture FA-2026-000123 Résidence Les Tilleuls;1655,00;;;02/03/2026');
    assert.equal(lignes[2], 'VE;31/01/2026;FA-2026-000123;706000;;Facture FA-2026-000123 Résidence Les Tilleuls;;1000,00;CTN00017-P1;02/03/2026');
    assert.equal(lignes.length, 7); // en-tête + 5 écritures + fin de fichier
    const parPiece = profil({ niveau: 'pieces', colonnes: [{ titre: 'N', source: 'numeroPiece' }, { titre: 'TTC', source: 'montantTTC' }, { titre: 'Lot', source: 'numeroLot' }], fichier: { ...profilParDefaut().fichier, entete: false, finLigne: 'lf', decimal: '.' } });
    assert.equal(genererFichier(parPiece, [PIECE_EXEMPLE], { lot: 'L1' }), 'FA-2026-000123;1655.00;L1\n');
    // Texte contenant le séparateur : entre guillemets.
    assert.equal(genererFichier(profil({ colonnes: [{ titre: 'x', source: 'fixe', valeur: 'a;b "c"' }], fichier: { ...profilParDefaut().fichier, entete: false } }), [PIECE_EXEMPLE], { lot: '' }).split('\r\n')[0], '"a;b ""c"""');
});

test('positions fixes : largeurs, alignement, remplissage ; montants en centimes ; formats de date', () => {
    const p = profil({
        fichier: { ...profilParDefaut().fichier, format: 'positions', entete: false, decimal: 'aucun', formatDate: 'AAAAMMJJ', finLigne: 'lf' },
        colonnes: [{ titre: 'J', source: 'journal', largeur: 3 }, { titre: 'D', source: 'datePiece', largeur: 8 }, { titre: 'C', source: 'compte', largeur: 8 }, { titre: 'M', source: 'montantAbsolu', largeur: 10, alignement: 'droite', remplissage: '0' }, { titre: 'S', source: 'sens', largeur: 1 }],
    });
    assert.equal(genererFichier(p, [PIECE_EXEMPLE], { lot: '' }).split('\n')[0], 'VE 20260131411000  0000165500D');
    assert.deepEqual(controlerProfil({ ...p, colonnes: [{ titre: 'x', source: 'compte' }] }), ['Colonne 1 (x) : largeur obligatoire en positions fixes.']);
    assert.equal(formaterDate('2026-01-31', 'JJMMAA'), '310126');
});

test('encodage : UTF-8 avec BOM, Windows-1252 (€, accents) ; nom du fichier', () => {
    assert.deepEqual([...encoder('é', 'utf8bom')], [0xef, 0xbb, 0xbf, 0xc3, 0xa9]);
    assert.deepEqual([...encoder('é€œ☃', 'windows1252')], [0xe9, 0x80, 0x9c, 0x3f]);
    assert.equal(nomFichier(profil(), { societe: 'ZEN', du: '2026-01-01', au: '2026-01-31', lot: 'EXC-2026-0001', date: '2026-02-01' }), 'VENTES_ZEN_2026-01-01_2026-01-31_EXC-2026-0001.csv');
    assert.ok(controlerProfil({ ...profilParDefaut(), niveau: 'pieces' }).some(e => /n'existe qu'au niveau des écritures/.test(e)));
});
