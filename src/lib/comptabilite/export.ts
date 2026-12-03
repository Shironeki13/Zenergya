/**
 * Export comptable (logique pure, partagée par le navigateur et le serveur).
 *
 * Un **profil d'export** décrit le fichier attendu par l'outil comptable, quel qu'il soit : format (délimité ou à
 * positions fixes), encodage, dates, nombres, sens des montants, comptes (client, produits par activité, TVA par
 * taux) et colonnes, composées librement (champ ou valeur fixe).
 *
 * Une pièce (facture émise ou avoir) donne des **écritures** : le client (TTC), les produits (HT, regroupés par compte
 * et analytique) et la TVA (par taux). Montants signés : positif = débit, négatif = crédit. Les avoirs, enregistrés
 * en négatif, donnent naturellement les écritures inverses.
 */
import { roundCents, sumCents } from '@/lib/money';
import type { AnalytiqueLigne, CodesAnalytiques } from '@/lib/analytique';

// --- Profil ---

export type SourceColonne =
    | 'fixe' | 'journal' | 'datePiece' | 'dateEcheance' | 'numeroPiece' | 'typePiece' | 'compte' | 'compteAuxiliaire'
    | 'libelle' | 'debit' | 'credit' | 'montant' | 'montantAbsolu' | 'sens' | 'tauxTva'
    | 'montantHT' | 'montantTVA' | 'montantTTC'
    | 'analytique' | 'analytiqueClient' | 'analytiqueContrat' | 'analytiquePrestation' | 'analytiqueSite'
    | 'activite' | 'codeClient' | 'refClient' | 'nomClient' | 'numeroContrat' | 'societe' | 'periodeDebut' | 'periodeFin'
    | 'facturesOrigine' | 'numeroLot' | 'numeroLigne' | 'devise';

export const SOURCES: { id: SourceColonne; label: string; niveau?: 'ecritures' | 'pieces' }[] = [
    { id: 'fixe', label: 'Valeur fixe' },
    { id: 'journal', label: 'Code journal' },
    { id: 'datePiece', label: 'Date de la pièce' },
    { id: 'dateEcheance', label: "Date d'échéance" },
    { id: 'numeroPiece', label: 'N° de pièce' },
    { id: 'typePiece', label: 'Type de pièce (code facture / avoir)' },
    { id: 'compte', label: 'Compte général' },
    { id: 'compteAuxiliaire', label: 'Compte auxiliaire (ligne client)' },
    { id: 'libelle', label: "Libellé de l'écriture" },
    { id: 'debit', label: 'Débit', niveau: 'ecritures' },
    { id: 'credit', label: 'Crédit', niveau: 'ecritures' },
    { id: 'montant', label: 'Montant signé (débit +, crédit −)', niveau: 'ecritures' },
    { id: 'montantAbsolu', label: 'Montant (sans signe)', niveau: 'ecritures' },
    { id: 'sens', label: 'Sens (D / C)', niveau: 'ecritures' },
    { id: 'tauxTva', label: 'Taux de TVA (%)' },
    { id: 'montantHT', label: 'Montant HT de la pièce' },
    { id: 'montantTVA', label: 'Montant TVA de la pièce' },
    { id: 'montantTTC', label: 'Montant TTC de la pièce' },
    { id: 'analytique', label: 'Analytique (code le plus fin)' },
    { id: 'analytiqueClient', label: 'Analytique client' },
    { id: 'analytiqueContrat', label: 'Analytique contrat / affaire' },
    { id: 'analytiquePrestation', label: 'Analytique prestation' },
    { id: 'analytiqueSite', label: 'Analytique site' },
    { id: 'activite', label: "Code de l'activité" },
    { id: 'codeClient', label: 'Code client' },
    { id: 'refClient', label: 'Réf. externe du client' },
    { id: 'nomClient', label: 'Nom du client' },
    { id: 'numeroContrat', label: 'N° de contrat' },
    { id: 'societe', label: 'Code de la société' },
    { id: 'periodeDebut', label: 'Début de période facturée' },
    { id: 'periodeFin', label: 'Fin de période facturée' },
    { id: 'facturesOrigine', label: "Factures d'origine (avoir)" },
    { id: 'numeroLot', label: "N° du lot d'export" },
    { id: 'numeroLigne', label: 'N° de ligne dans la pièce' },
    { id: 'devise', label: 'Devise (EUR)' },
];
const SOURCE_IDS = new Set(SOURCES.map(s => s.id));

export type ColonneExport = {
    titre: string;
    source: SourceColonne;
    /** Valeur fixe (source « fixe »). */
    valeur?: string;
    /** Positions fixes : largeur (obligatoire) ; délimité : longueur maximale (facultative). */
    largeur?: number;
    alignement?: 'gauche' | 'droite';
    /** Caractère de remplissage (positions fixes) : espace ou zéro. */
    remplissage?: ' ' | '0';
};

export type ProfilExportComptable = {
    id: string;
    nom: string;
    /** Sociétés concernées (vide : toutes). */
    companyIds: string[];
    actif: boolean;
    fichier: {
        format: 'delimite' | 'positions';
        separateur: ';' | ',' | '\t' | '|';
        encodage: 'utf8' | 'utf8bom' | 'windows1252';
        entete: boolean;
        finLigne: 'crlf' | 'lf';
        /** Modèle de date : JJ, MM, AAAA, AA (ex. « JJ/MM/AAAA », « AAAAMMJJ »). */
        formatDate: string;
        /** Séparateur décimal ; « aucun » : montant en centimes, sans séparateur. */
        decimal: ',' | '.' | 'aucun';
        /** Délimité : texte entre guillemets. */
        guillemets: boolean;
        /** Modèle du nom : {societe} {du} {au} {lot} {date}. */
        nomFichier: string;
    };
    /** Une ligne par écriture (client, produits, TVA), ou une ligne par pièce. */
    niveau: 'ecritures' | 'pieces';
    /** Regroupement des produits : par compte, par compte et analytique, ou une écriture par ligne de facture. */
    regroupement: 'compte' | 'analytique' | 'ligne';
    sens: { debit: string; credit: string };
    typesPiece: { facture: string; avoir: string };
    /** Modèle du libellé : {type} {numero} {client} {contrat} {periode}. */
    libelle: string;
    comptes: {
        journalVentes: string;
        journalAvoirs: string;
        client: string;
        /** Compte auxiliaire de la ligne client : code client, réf. externe, ou aucun. */
        auxiliaire: 'codeClient' | 'refClient' | 'aucun';
        produitDefaut: string;
        /** Code d'activité → compte de produit. */
        produits: Record<string, string>;
        tvaDefaut: string;
        /** Taux (en %, ex. « 20 », « 5.5 ») → compte de TVA collectée. */
        tva: Record<string, string>;
    };
    analytiqueObligatoire: boolean;
    colonnes: ColonneExport[];
};

/** Profil de départ : écritures de ventes, CSV point-virgule, débit / crédit. */
export function profilParDefaut(): Omit<ProfilExportComptable, 'id'> {
    return {
        nom: 'Écritures de ventes',
        companyIds: [],
        actif: true,
        fichier: { format: 'delimite', separateur: ';', encodage: 'utf8bom', entete: true, finLigne: 'crlf', formatDate: 'JJ/MM/AAAA', decimal: ',', guillemets: false, nomFichier: 'VENTES_{societe}_{du}_{au}_{lot}.csv' },
        niveau: 'ecritures',
        regroupement: 'analytique',
        sens: { debit: 'D', credit: 'C' },
        typesPiece: { facture: 'FA', avoir: 'AV' },
        libelle: '{type} {numero} {client}',
        comptes: { journalVentes: 'VE', journalAvoirs: 'VE', client: '411000', auxiliaire: 'codeClient', produitDefaut: '706000', produits: {}, tvaDefaut: '445710', tva: {} },
        analytiqueObligatoire: false,
        colonnes: [
            { titre: 'Journal', source: 'journal' },
            { titre: 'Date', source: 'datePiece' },
            { titre: 'Pièce', source: 'numeroPiece' },
            { titre: 'Compte', source: 'compte' },
            { titre: 'Auxiliaire', source: 'compteAuxiliaire' },
            { titre: 'Libellé', source: 'libelle' },
            { titre: 'Débit', source: 'debit' },
            { titre: 'Crédit', source: 'credit' },
            { titre: 'Analytique', source: 'analytique' },
            { titre: 'Échéance', source: 'dateEcheance' },
        ],
    };
}

/** Anomalies d'un profil (vide : enregistrable). */
export function controlerProfil(p: Omit<ProfilExportComptable, 'id'>): string[] {
    const e: string[] = [];
    if (!p.nom?.trim()) e.push('Nom du profil obligatoire.');
    if (!p.colonnes?.length) e.push('Au moins une colonne.');
    for (const [i, c] of (p.colonnes ?? []).entries()) {
        if (!SOURCE_IDS.has(c.source)) e.push(`Colonne ${i + 1} : champ inconnu.`);
        if (p.fichier.format === 'positions' && !(Number(c.largeur) > 0)) e.push(`Colonne ${i + 1} (${c.titre || c.source}) : largeur obligatoire en positions fixes.`);
        if (p.niveau === 'pieces' && SOURCES.find(s => s.id === c.source)?.niveau === 'ecritures') e.push(`Colonne ${i + 1} : « ${SOURCES.find(s => s.id === c.source)?.label} » n'existe qu'au niveau des écritures.`);
    }
    if (!/(JJ|MM|AA)/.test(p.fichier.formatDate ?? '')) e.push('Format de date : utiliser JJ, MM, AAAA ou AA.');
    if (!p.comptes.client?.trim()) e.push('Compte client obligatoire.');
    return e;
}

// --- Pièces et écritures ---

export type LignePiece = { montant: number; activite: string; tauxTva?: number; libelle?: string; analytique?: AnalytiqueLigne };
export type PieceComptable = {
    type: 'facture' | 'avoir';
    id: string;
    numero: string;
    date: string;              // AAAA-MM-JJ
    echeance?: string;         // AAAA-MM-JJ
    clientId: string;
    clientNom: string;
    codeClient?: string;
    refClient?: string;
    contratNumero?: string;
    companyId?: string;
    societeCode?: string;
    ht: number; tva: number; ttc: number;
    lignes: LignePiece[];
    /** TVA par taux (montants signés). */
    ventilationTva: { taux: number; montant: number }[];
    periodeDebut?: string; periodeFin?: string;
    facturesOrigine?: string[];
};

export type Ecriture = {
    piece: PieceComptable;
    numeroLigne: number;
    nature: 'client' | 'produit' | 'tva';
    compte: string;
    auxiliaire: string;
    libelle: string;
    /** Positif : débit ; négatif : crédit. */
    montant: number;
    tauxTva?: number;
    activite?: string;
    analytique?: string;
    codes?: CodesAnalytiques;
};

const cleTaux = (t: number) => String(Math.round(t * 100) / 100);
export const compteProduit = (p: ProfilExportComptable, activite: string) => (p.comptes.produits[activite] || p.comptes.produitDefaut || '').trim();
export const compteTva = (p: ProfilExportComptable, taux: number) => (p.comptes.tva[cleTaux(taux)] || p.comptes.tvaDefaut || '').trim();
const auxiliaire = (p: ProfilExportComptable, piece: PieceComptable) => (p.comptes.auxiliaire === 'codeClient' ? piece.codeClient : p.comptes.auxiliaire === 'refClient' ? piece.refClient : '') ?? '';

function libelleDe(p: ProfilExportComptable, piece: PieceComptable): string {
    const periode = piece.periodeDebut && piece.periodeFin ? `${piece.periodeDebut} au ${piece.periodeFin}` : '';
    return (p.libelle || '{type} {numero} {client}')
        .replace(/\{type\}/g, piece.type === 'avoir' ? 'Avoir' : 'Facture').replace(/\{numero\}/g, piece.numero)
        .replace(/\{client\}/g, piece.clientNom).replace(/\{contrat\}/g, piece.contratNumero ?? '').replace(/\{periode\}/g, periode)
        .replace(/\s+/g, ' ').trim();
}

/**
 * Écritures d'une pièce : client (TTC, débit pour une facture), produits (HT, crédit) regroupés selon le profil, TVA
 * par taux (crédit). Les produits sont ajustés au centime sur le HT de la pièce (arrondis des lignes).
 */
export function ecrituresDePiece(p: ProfilExportComptable, piece: PieceComptable): Ecriture[] {
    const lib = libelleDe(p, piece);
    const base = { piece, libelle: lib };
    const out: Omit<Ecriture, 'numeroLigne'>[] = [{ ...base, nature: 'client', compte: p.comptes.client.trim(), auxiliaire: auxiliaire(p, piece), montant: roundCents(piece.ttc) }];

    const groupes = new Map<string, Omit<Ecriture, 'numeroLigne'> & { parts: number[] }>();
    piece.lignes.forEach((l, i) => {
        const compte = compteProduit(p, l.activite);
        const code = l.analytique?.code ?? '';
        const cle = p.regroupement === 'ligne' ? `l${i}` : p.regroupement === 'analytique' ? `${compte}|${code}|${l.activite}` : compte;
        const g = groupes.get(cle) ?? { ...base, nature: 'produit' as const, compte, auxiliaire: '', montant: 0, parts: [], activite: l.activite, analytique: code || undefined, codes: l.analytique?.codes };
        if (g.activite !== l.activite) g.activite = undefined;
        if ((g.analytique ?? '') !== code) { g.analytique = undefined; g.codes = undefined; }
        g.parts.push(-l.montant);
        groupes.set(cle, g);
    });
    const produits = [...groupes.values()].map(({ parts, ...g }) => ({ ...g, montant: sumCents(parts) }));
    // Arrondis : la somme des produits égale le HT de la pièce (écart reporté sur le plus gros produit).
    const ecart = roundCents(-piece.ht - sumCents(produits.map(x => x.montant)));
    if (ecart !== 0 && produits.length && Math.abs(ecart) <= 0.05 * Math.max(1, produits.length)) {
        const plus = produits.reduce((a, b) => (Math.abs(b.montant) > Math.abs(a.montant) ? b : a));
        plus.montant = roundCents(plus.montant + ecart);
    }
    out.push(...produits.filter(x => x.montant !== 0));

    for (const v of piece.ventilationTva) if (roundCents(v.montant) !== 0) out.push({ ...base, nature: 'tva', compte: compteTva(p, v.taux), auxiliaire: '', montant: roundCents(-v.montant), tauxTva: v.taux });
    return out.map((e, i) => ({ ...e, numeroLigne: i + 1 }));
}

/** Anomalies bloquantes d'une pièce (comptes manquants, déséquilibre, analytique exigée). */
export function anomaliesPiece(p: ProfilExportComptable, piece: PieceComptable, ecritures = ecrituresDePiece(p, piece)): string[] {
    const a: string[] = [];
    const solde = sumCents(ecritures.map(e => e.montant));
    if (solde !== 0) a.push(`écritures déséquilibrées (écart ${solde.toFixed(2)} €)`);
    if (roundCents(piece.ht + piece.tva) !== roundCents(piece.ttc)) a.push('HT + TVA différent du TTC');
    for (const e of ecritures) {
        if (!e.compte) a.push(e.nature === 'tva' ? `compte de TVA manquant (taux ${e.tauxTva} %)` : `compte de produit manquant (activité ${e.activite ?? '?'})`);
        if (e.nature === 'client' && p.comptes.auxiliaire !== 'aucun' && !e.auxiliaire) a.push(p.comptes.auxiliaire === 'codeClient' ? 'code client manquant (compte auxiliaire)' : 'réf. externe du client manquante (compte auxiliaire)');
        if (e.nature === 'produit' && p.analytiqueObligatoire && !e.analytique) a.push('analytique manquante sur une ligne de produit');
    }
    return [...new Set(a)];
}

// --- Fichier ---

export function formaterDate(iso: string | undefined, modele: string): string {
    if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '';
    const [a, m, j] = [iso.slice(0, 4), iso.slice(5, 7), iso.slice(8, 10)];
    return modele.replace(/AAAA/g, a).replace(/AA/g, a.slice(2)).replace(/MM/g, m).replace(/JJ/g, j);
}

export function formaterMontant(v: number | undefined, decimal: ProfilExportComptable['fichier']['decimal']): string {
    if (v === undefined || v === null || Number.isNaN(v)) return '';
    const x = roundCents(v);
    if (decimal === 'aucun') return String(Math.round(x * 100));
    return x.toFixed(2).replace('.', decimal);
}

type Contexte = { lot: string };

/** Valeur brute d'une colonne pour une écriture (niveau écritures) ou une pièce (niveau pièces). */
function valeur(p: ProfilExportComptable, c: ColonneExport, e: Ecriture, ctx: Contexte): string {
    const piece = e.piece;
    const mt = (v: number | undefined) => formaterMontant(v, p.fichier.decimal);
    const codes = e.codes ?? {};
    switch (c.source) {
        case 'fixe': return c.valeur ?? '';
        case 'journal': return piece.type === 'avoir' ? p.comptes.journalAvoirs : p.comptes.journalVentes;
        case 'datePiece': return formaterDate(piece.date, p.fichier.formatDate);
        case 'dateEcheance': return formaterDate(piece.echeance ?? piece.date, p.fichier.formatDate);
        case 'numeroPiece': return piece.numero;
        case 'typePiece': return piece.type === 'avoir' ? p.typesPiece.avoir : p.typesPiece.facture;
        case 'compte': return e.compte;
        case 'compteAuxiliaire': return e.auxiliaire;
        case 'libelle': return e.libelle;
        case 'debit': return e.montant > 0 ? mt(e.montant) : '';
        case 'credit': return e.montant < 0 ? mt(-e.montant) : '';
        case 'montant': return mt(e.montant);
        case 'montantAbsolu': return mt(Math.abs(e.montant));
        case 'sens': return e.montant >= 0 ? p.sens.debit : p.sens.credit;
        case 'tauxTva': return e.tauxTva !== undefined ? formaterMontant(e.tauxTva, p.fichier.decimal === 'aucun' ? ',' : p.fichier.decimal) : '';
        case 'montantHT': return mt(piece.ht);
        case 'montantTVA': return mt(piece.tva);
        case 'montantTTC': return mt(piece.ttc);
        case 'analytique': return e.analytique ?? '';
        case 'analytiqueClient': return codes.client ?? '';
        case 'analytiqueContrat': return codes.contrat ?? codes.affaire ?? '';
        case 'analytiquePrestation': return codes.prestation ?? '';
        case 'analytiqueSite': return codes.site ?? '';
        case 'activite': return e.activite ?? '';
        case 'codeClient': return piece.codeClient ?? '';
        case 'refClient': return piece.refClient ?? '';
        case 'nomClient': return piece.clientNom;
        case 'numeroContrat': return piece.contratNumero ?? '';
        case 'societe': return piece.societeCode ?? '';
        case 'periodeDebut': return formaterDate(piece.periodeDebut, p.fichier.formatDate);
        case 'periodeFin': return formaterDate(piece.periodeFin, p.fichier.formatDate);
        case 'facturesOrigine': return (piece.facturesOrigine ?? []).join(' ');
        case 'numeroLot': return ctx.lot;
        case 'numeroLigne': return String(e.numeroLigne);
        case 'devise': return 'EUR';
        default: return '';
    }
}

function cellule(p: ProfilExportComptable, c: ColonneExport, brut: string): string {
    const v = brut.replace(/[\r\n]+/g, ' ');
    if (p.fichier.format === 'positions') {
        const l = Math.max(1, Number(c.largeur) || 1);
        const r = c.remplissage ?? ' ';
        const t = v.length > l ? v.slice(0, l) : v;
        return (c.alignement === 'droite' ? t.padStart(l, r) : t.padEnd(l, r));
    }
    const t = c.largeur && c.largeur > 0 ? v.slice(0, c.largeur) : v;
    const doitCiter = p.fichier.guillemets || t.includes(p.fichier.separateur) || t.includes('"');
    return doitCiter ? `"${t.replace(/"/g, '""')}"` : t;
}

/** Lignes (écritures, ou une par pièce) à écrire dans le fichier. */
export function lignesExport(p: ProfilExportComptable, pieces: PieceComptable[]): Ecriture[] {
    if (p.niveau === 'pieces') {
        return pieces.map(piece => {
            const e = ecrituresDePiece(p, piece);
            const produits = e.filter(x => x.nature === 'produit');
            const unique = <T,>(l: (T | undefined)[]) => (new Set(l).size === 1 ? l[0] : undefined);
            return { ...e[0], numeroLigne: 1, analytique: unique(produits.map(x => x.analytique)), activite: unique(produits.map(x => x.activite)), codes: produits[0]?.codes };
        });
    }
    return pieces.flatMap(piece => ecrituresDePiece(p, piece));
}

/** Contenu texte du fichier. */
export function genererFichier(p: ProfilExportComptable, pieces: PieceComptable[], ctx: Contexte): string {
    const fin = p.fichier.finLigne === 'crlf' ? '\r\n' : '\n';
    const sep = p.fichier.format === 'positions' ? '' : p.fichier.separateur;
    const lignes: string[] = [];
    if (p.fichier.entete) lignes.push(p.colonnes.map(c => cellule(p, c, c.titre || c.source)).join(sep));
    for (const e of lignesExport(p, pieces)) lignes.push(p.colonnes.map(c => cellule(p, c, valeur(p, c, e, ctx))).join(sep));
    return lignes.join(fin) + (lignes.length ? fin : '');
}

export function nomFichier(p: ProfilExportComptable, x: { societe?: string; du: string; au: string; lot: string; date: string }): string {
    const nettoye = (s: string) => s.replace(/[\\/:*?"<>|\s]+/g, '-');
    const n = (p.fichier.nomFichier || 'export_{lot}.csv')
        .replace(/\{societe\}/g, x.societe || 'TOUTES').replace(/\{du\}/g, x.du).replace(/\{au\}/g, x.au).replace(/\{lot\}/g, x.lot).replace(/\{date\}/g, x.date);
    return nettoye(n);
}

// --- Encodage ---

/** Caractères propres à Windows-1252 (0x80–0x9F). */
const CP1252: Record<string, number> = {
    '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e,
    '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f,
};

/** Octets du fichier dans l'encodage du profil (Windows-1252 : caractère absent remplacé par « ? »). */
export function encoder(texte: string, encodage: ProfilExportComptable['fichier']['encodage']): Uint8Array {
    if (encodage !== 'windows1252') {
        const corps = new TextEncoder().encode(texte);
        if (encodage !== 'utf8bom') return corps;
        const out = new Uint8Array(corps.length + 3);
        out.set([0xef, 0xbb, 0xbf]); out.set(corps, 3);
        return out;
    }
    const out: number[] = [];
    for (const ch of texte) {
        const c = ch.codePointAt(0)!;
        out.push(CP1252[ch] ?? (c < 0x80 || (c >= 0xa0 && c <= 0xff) ? c : 0x3f));
    }
    return Uint8Array.from(out);
}

// --- Pièce exemple (aperçu du profil) ---

export const PIECE_EXEMPLE: PieceComptable = {
    type: 'facture', id: 'exemple', numero: 'FA-2026-000123', date: '2026-01-31', echeance: '2026-03-02',
    clientId: 'c', clientNom: 'Résidence Les Tilleuls', codeClient: 'CLI-00042', refClient: '411TIL', contratNumero: 'CTN-00017',
    societeCode: 'ZEN', ht: 1500, tva: 155, ttc: 1655,
    lignes: [
        { montant: 1000, activite: 'P1', tauxTva: 5.5, analytique: { code: 'CTN00017-P1', codes: { client: 'CLI00042', contrat: 'CTN00017', prestation: 'CTN00017-P1' }, axes: {} } },
        { montant: 500, activite: 'P2', tauxTva: 20, analytique: { code: 'CTN00017-P2', codes: { client: 'CLI00042', contrat: 'CTN00017', prestation: 'CTN00017-P2' }, axes: {} } },
    ],
    ventilationTva: [{ taux: 5.5, montant: 55 }, { taux: 20, montant: 100 }],
    periodeDebut: '2026-01-01', periodeFin: '2026-01-31',
};
