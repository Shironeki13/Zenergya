import 'server-only';
import { createHash } from 'node:crypto';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { adminBucket, adminDb } from '@/lib/firebase-admin';
import { gardePerimetre } from '@/lib/auth/perimetre-server';
import type { SessionUser } from '@/lib/auth/server';
import { convertir } from '@/services/donnees-admin';
import { roundCents, sumCents } from '@/lib/money';
import {
    anomaliesPiece, controlerProfil, ecrituresDePiece, encoder, genererFichier, lignesExport, nomFichier,
    type PieceComptable, type ProfilExportComptable,
} from '@/lib/comptabilite/export';
import type { AnalytiqueLigne } from '@/lib/analytique';

/**
 * Export comptable des factures émises et des avoirs.
 *
 * - Profils d'export (collection `profilsExportComptable`) : décrivent le fichier attendu par l'outil comptable.
 * - Un export crée un **lot** numéroté (`exportsComptables`, EXC-AAAA-0001) et marque chaque pièce
 *   (`comptabilite: { lotId, lotNumero, exporteLe, par }`) : une pièce marquée n'est plus proposée. Le marquage se fait
 *   par transactions : une pièce déjà marquée (export concurrent) annule tout l'export.
 * - Le fichier est archivé dans Cloud Storage (empreinte SHA-256 sur le lot) ; le profil utilisé est figé sur le lot.
 * - Un administrateur peut annuler un lot (motif obligatoire) : ses pièces redeviennent exportables, l'annulation est
 *   gardée sur chaque pièce (`comptabiliteAnnulations`) et sur le lot.
 */

const PROFILS = 'profilsExportComptable';
const LOTS = 'exportsComptables';
const MARQUAGE_PAR_TRANSACTION = 200;

type Doc = { id: string } & Record<string, unknown>;
const s = (v: unknown) => (v === undefined || v === null ? '' : String(v));
const n = (v: unknown) => Number(v) || 0;
const docs = (q: FirebaseFirestore.QuerySnapshot): Doc[] => q.docs.map(d => convertir({ id: d.id, ...d.data() }) as Doc);

/** Jour (AAAA-MM-JJ, heure de Paris) d'une date ISO ou d'un jour. */
export function jourParis(v: unknown): string {
    const x = s(v);
    if (/^\d{4}-\d{2}-\d{2}$/.test(x)) return x;
    const d = new Date(x);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
}
const estJour = (x: string) => /^\d{4}-\d{2}-\d{2}$/.test(x);

// --- Profils ---

export async function listerProfils(): Promise<ProfilExportComptable[]> {
    return docs(await adminDb.collection(PROFILS).get()).map(d => d as unknown as ProfilExportComptable).sort((a, b) => a.nom.localeCompare(b.nom));
}

async function profil(id: string): Promise<ProfilExportComptable> {
    const d = await adminDb.collection(PROFILS).doc(id || '-').get();
    if (!d.exists) throw new Error("Profil d'export introuvable.");
    return { ...(d.data() as Omit<ProfilExportComptable, 'id'>), id: d.id };
}

export async function enregistrerProfil(p: Omit<ProfilExportComptable, 'id'> & { id?: string }): Promise<ProfilExportComptable> {
    const { id, ...data } = JSON.parse(JSON.stringify(p)) as ProfilExportComptable;
    const erreurs = controlerProfil(data);
    if (erreurs.length) throw new Error(erreurs.join(' '));
    const ref = id ? adminDb.collection(PROFILS).doc(id) : adminDb.collection(PROFILS).doc();
    if (id && !(await ref.get()).exists) throw new Error("Profil d'export introuvable.");
    await ref.set(data);
    return { ...data, id: ref.id };
}

export async function supprimerProfil(id: string): Promise<void> {
    const ref = adminDb.collection(PROFILS).doc(id || '-');
    if (!(await ref.get()).exists) throw new Error("Profil d'export introuvable.");
    await ref.delete();
}

// --- Pièces ---

async function lireParIds(coll: string, ids: string[]): Promise<Map<string, Doc>> {
    const out = new Map<string, Doc>();
    const uniques = [...new Set(ids.filter(Boolean))];
    for (let i = 0; i < uniques.length; i += 200) {
        const refs = uniques.slice(i, i + 200).map(id => adminDb.collection(coll).doc(id));
        for (const d of await adminDb.getAll(...refs)) if (d.exists) out.set(d.id, convertir({ id: d.id, ...d.data() }) as Doc);
    }
    return out;
}

/** Documents d'une période (date en horodatage, ou en texte ISO pour les anciennes écritures). */
async function dePeriode(coll: string, du: string, au: string): Promise<Doc[]> {
    const c = adminDb.collection(coll);
    // Marge d'un jour de chaque côté (fuseau), puis filtre exact sur le jour de Paris.
    const avant = new Date(`${du}T00:00:00Z`); avant.setUTCDate(avant.getUTCDate() - 1);
    const apres = new Date(`${au}T23:59:59.999Z`); apres.setUTCDate(apres.getUTCDate() + 1);
    const [a, b] = await Promise.all([
        c.where('date', '>=', Timestamp.fromDate(avant)).where('date', '<=', Timestamp.fromDate(apres)).get(),
        c.where('date', '>=', avant.toISOString().slice(0, 10)).where('date', '<=', `${apres.toISOString().slice(0, 10)}T23:59:59.999Z`).get(),
    ]);
    const tout = [...new Map([...docs(a), ...docs(b)].map(d => [d.id, d])).values()];
    return tout.filter(d => { const j = jourParis(d.date); return j >= du && j <= au; });
}

/** TVA par taux d'une pièce (ventilation enregistrée, sinon taux unique). */
function ventilation(d: Doc): { taux: number; montant: number }[] {
    const v = Array.isArray(d.vatBreakdown) ? (d.vatBreakdown as { rate: number; amount: number }[]) : [];
    if (v.length) return v.map(x => ({ taux: n(x.rate), montant: roundCents(n(x.amount)) }));
    const tax = roundCents(n(d.tax));
    if (!tax) return [];
    const taux = d.taxRate !== undefined ? roundCents(n(d.taxRate) * 100) : n(((d.lineItems as { vatRate?: number }[] | undefined) ?? []).find(l => l.vatRate !== undefined)?.vatRate);
    return [{ taux, montant: tax }];
}

type Sources = { clients: Map<string, Doc>; contrats: Map<string, Doc>; societes: Map<string, Doc>; factures: Map<string, Doc> };

function versPiece(d: Doc, type: 'facture' | 'avoir', src: Sources): PieceComptable {
    const client = src.clients.get(s(d.clientId));
    const contrat = src.contrats.get(s(d.contractId));
    const societe = src.societes.get(s(d.companyId) || s(contrat?.companyId) || s(client?.companyId));
    const lignes = ((d.lineItems as Record<string, unknown>[] | undefined) ?? []).map(l => ({
        montant: roundCents(n(l.total)), activite: s(l.activityCode), tauxTva: l.vatRate === undefined ? undefined : n(l.vatRate),
        libelle: s(l.description), analytique: l.analytique as AnalytiqueLigne | undefined,
    }));
    const debut = lignes.length ? ((d.lineItems as { periodStartDate?: string }[]).map(l => l.periodStartDate).filter(Boolean).sort()[0]) : undefined;
    const fin = lignes.length ? ((d.lineItems as { periodEndDate?: string }[]).map(l => l.periodEndDate).filter(Boolean).sort().at(-1)) : undefined;
    return {
        type, id: d.id,
        numero: type === 'avoir' ? s(d.creditNoteNumber) : s(d.invoiceNumber),
        date: jourParis(d.date), echeance: d.dueDate ? jourParis(d.dueDate) : undefined,
        clientId: s(d.clientId), clientNom: s(d.clientName) || s(client?.name),
        codeClient: s(client?.externalCode) || undefined, refClient: s(client?.externalRef) || undefined,
        contratNumero: s(contrat?.contractNumber) || undefined,
        companyId: s(societe?.id) || undefined, societeCode: s(societe?.code) || undefined,
        ht: roundCents(n(d.subtotal)), tva: roundCents(n(d.tax)), ttc: roundCents(n(d.total)),
        lignes, ventilationTva: ventilation(d),
        periodeDebut: (d.periodStartDate ? jourParis(d.periodStartDate) : debut) || undefined,
        periodeFin: (d.periodEndDate ? jourParis(d.periodEndDate) : fin) || undefined,
        facturesOrigine: type === 'avoir' ? ((d.originalInvoiceIds as string[] | undefined) ?? []).map(id => s(src.factures.get(id)?.invoiceNumber) || id) : undefined,
    };
}

export type Selection = { profilId: string; du: string; au: string; companyId?: string };

/** Factures émises et avoirs de la période, dans le périmètre et les sociétés du profil, avec leur marquage. */
async function piecesDeLaPeriode(sel: Selection, user: SessionUser, p: ProfilExportComptable): Promise<{ piece: PieceComptable; doc: Doc; coll: 'invoices' | 'creditNotes' }[]> {
    if (!estJour(sel.du) || !estJour(sel.au) || sel.au < sel.du) throw new Error('Période : dates de début et de fin, dans l\'ordre.');
    const garde = gardePerimetre(user);
    const [factures, avoirs] = await Promise.all([dePeriode('invoices', sel.du, sel.au), dePeriode('creditNotes', sel.du, sel.au)]);
    const emises = factures.filter(f => s(f.invoiceNumber) && s(f.status) !== 'proforma');
    const numerotes = avoirs.filter(a => s(a.creditNoteNumber));
    const tous = await garde.filtrer([...emises, ...numerotes], d => s(d.clientId));
    const [clients, contrats, societes, originales] = await Promise.all([
        lireParIds('clients', tous.map(d => s(d.clientId))),
        lireParIds('contracts', tous.map(d => s(d.contractId))),
        adminDb.collection('companies').get().then(q => new Map(docs(q).map(d => [d.id, d]))),
        lireParIds('invoices', numerotes.flatMap(a => (a.originalInvoiceIds as string[] | undefined) ?? [])),
    ]);
    const src: Sources = { clients, contrats, societes, factures: originales };
    const societesDuProfil = new Set(p.companyIds ?? []);
    return tous
        .map(d => {
            const type = 'creditNoteNumber' in d && s(d.creditNoteNumber) ? 'avoir' as const : 'facture' as const;
            return { piece: versPiece(d, type, src), doc: d, coll: type === 'avoir' ? 'creditNotes' as const : 'invoices' as const };
        })
        .filter(x => (!sel.companyId || x.piece.companyId === sel.companyId) && (!societesDuProfil.size || societesDuProfil.has(x.piece.companyId ?? '')))
        .sort((a, b) => a.piece.date.localeCompare(b.piece.date) || a.piece.numero.localeCompare(b.piece.numero));
}

const marquee = (d: Doc) => !!(d.comptabilite as { lotId?: string } | undefined)?.lotId;

export type LignePreparation = {
    id: string; type: 'facture' | 'avoir'; numero: string; date: string; client: string; ht: number; tva: number; ttc: number;
    anomalies: string[]; exporteLe?: string; lotNumero?: string;
};
export type Preparation = {
    aExporter: LignePreparation[];
    dejaExportees: LignePreparation[];
    totaux: { pieces: number; ecritures: number; debit: number; credit: number; ht: number; tva: number; ttc: number };
    anomalies: number;
    apercu: string;
};

/** Pièces de la période : à exporter (avec leurs anomalies) et déjà exportées ; aperçu des premières lignes du fichier. */
export async function preparerExport(sel: Selection, user: SessionUser): Promise<Preparation> {
    const p = await profil(sel.profilId);
    const toutes = await piecesDeLaPeriode(sel, user, p);
    const ligne = (x: (typeof toutes)[number]): LignePreparation => {
        const c = x.doc.comptabilite as { exporteLe?: string; lotNumero?: string } | undefined;
        return {
            id: x.piece.id, type: x.piece.type, numero: x.piece.numero, date: x.piece.date, client: x.piece.clientNom,
            ht: x.piece.ht, tva: x.piece.tva, ttc: x.piece.ttc, anomalies: marquee(x.doc) ? [] : anomaliesPiece(p, x.piece),
            ...(c?.exporteLe && { exporteLe: c.exporteLe, lotNumero: c.lotNumero }),
        };
    };
    const a = toutes.filter(x => !marquee(x.doc));
    const ecritures = a.flatMap(x => ecrituresDePiece(p, x.piece));
    const lignes = a.map(ligne);
    return {
        aExporter: lignes,
        dejaExportees: toutes.filter(x => marquee(x.doc)).map(ligne),
        totaux: {
            pieces: a.length, ecritures: p.niveau === 'pieces' ? a.length : ecritures.length,
            debit: sumCents(ecritures.filter(e => e.montant > 0).map(e => e.montant)), credit: sumCents(ecritures.filter(e => e.montant < 0).map(e => -e.montant)),
            ht: sumCents(a.map(x => x.piece.ht)), tva: sumCents(a.map(x => x.piece.tva)), ttc: sumCents(a.map(x => x.piece.ttc)),
        },
        anomalies: lignes.filter(l => l.anomalies.length).length,
        apercu: genererFichier(p, a.slice(0, 5).map(x => x.piece), { lot: 'EXC-AAAA-0000' }),
    };
}

// --- Export ---

export type LotExport = {
    id: string; numero: string; statut: 'en_cours' | 'exporte' | 'annule' | 'abandonne';
    creeLe: string; par: string; du: string; au: string; companyId?: string; societe?: string;
    profilId: string; profilNom: string; profil?: ProfilExportComptable;
    pieces: { id: string; type: 'facture' | 'avoir'; numero: string }[];
    totaux?: Preparation['totaux'];
    fichier?: { nom: string; path?: string; sha256: string; taille: number };
    annulation?: { le: string; par: string; motif: string };
};

async function numeroDeLot(): Promise<string> {
    const annee = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' }).slice(0, 4);
    const cle = `exportComptable${annee}`;
    const ref = adminDb.collection('config').doc('sequences');
    const suivant = await adminDb.runTransaction(async tx => {
        const v = n((await tx.get(ref)).get(cle)) + 1;
        tx.set(ref, { [cle]: v }, { merge: true });
        return v;
    });
    return `EXC-${annee}-${String(suivant).padStart(4, '0')}`;
}

/** Retire le marquage posé par un lot (abandon d'un export, ou annulation par un administrateur). */
async function retirerMarquage(lotId: string, pieces: LotExport['pieces'], annulation?: Record<string, unknown>): Promise<void> {
    for (let i = 0; i < pieces.length; i += MARQUAGE_PAR_TRANSACTION) {
        const tranche = pieces.slice(i, i + MARQUAGE_PAR_TRANSACTION);
        await adminDb.runTransaction(async tx => {
            const refs = tranche.map(x => adminDb.collection(x.type === 'avoir' ? 'creditNotes' : 'invoices').doc(x.id));
            const lus = await tx.getAll(...refs);
            lus.forEach((d, k) => {
                const c = d.get('comptabilite') as { lotId?: string; lotNumero?: string; exporteLe?: string } | undefined;
                if (!d.exists || c?.lotId !== lotId) return;
                tx.update(refs[k], {
                    comptabilite: FieldValue.delete(),
                    ...(annulation && { comptabiliteAnnulations: FieldValue.arrayUnion({ lotNumero: c.lotNumero, exporteLe: c.exporteLe, ...annulation }) }),
                });
            });
        });
    }
}

const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const base64 = (b: Uint8Array) => Buffer.from(b).toString('base64');

export type FichierExport = { nom: string; base64: string; encodage: string };

/**
 * Exporte les pièces non encore exportées de la période : refus s'il reste des anomalies ou rien à exporter. Crée le
 * lot, marque les pièces, archive le fichier et le renvoie.
 */
export async function exporter(sel: Selection, user: SessionUser): Promise<{ lot: LotExport; fichier: FichierExport }> {
    const p = await profil(sel.profilId);
    if (!p.actif) throw new Error('Ce profil d\'export est désactivé.');
    const toutes = await piecesDeLaPeriode(sel, user, p);
    const a = toutes.filter(x => !marquee(x.doc));
    if (!a.length) throw new Error('Aucune pièce à exporter sur cette période.');
    const enAnomalie = a.map(x => ({ x, an: anomaliesPiece(p, x.piece) })).filter(y => y.an.length);
    if (enAnomalie.length) throw new Error(`${enAnomalie.length} pièce(s) en anomalie, à corriger avant l'export (ex. ${enAnomalie[0].x.piece.numero} : ${enAnomalie[0].an.join(', ')}).`);

    const numero = await numeroDeLot();
    const lotRef = adminDb.collection(LOTS).doc();
    const maintenant = new Date().toISOString();
    const societe = sel.companyId ? s((await adminDb.collection('companies').doc(sel.companyId).get()).get('code')) : '';
    const pieces = a.map(x => ({ id: x.piece.id, type: x.piece.type, numero: x.piece.numero }));
    const ecritures = lignesExport(p, a.map(x => x.piece));
    const toutesEcritures = a.flatMap(x => ecrituresDePiece(p, x.piece));
    const totaux: Preparation['totaux'] = {
        pieces: a.length, ecritures: ecritures.length,
        debit: sumCents(toutesEcritures.filter(e => e.montant > 0).map(e => e.montant)), credit: sumCents(toutesEcritures.filter(e => e.montant < 0).map(e => -e.montant)),
        ht: sumCents(a.map(x => x.piece.ht)), tva: sumCents(a.map(x => x.piece.tva)), ttc: sumCents(a.map(x => x.piece.ttc)),
    };
    const lot: LotExport = {
        id: lotRef.id, numero, statut: 'en_cours', creeLe: maintenant, par: user.email, du: sel.du, au: sel.au,
        ...(sel.companyId && { companyId: sel.companyId, societe }), profilId: p.id, profilNom: p.nom, profil: p, pieces, totaux,
    };
    await lotRef.set(JSON.parse(JSON.stringify(lot)));

    // Marquage par tranches : une pièce déjà marquée entre-temps (export concurrent) abandonne tout l'export.
    const marque = { lotId: lotRef.id, lotNumero: numero, exporteLe: maintenant, par: user.email };
    const faites: LotExport['pieces'] = [];
    try {
        for (let i = 0; i < pieces.length; i += MARQUAGE_PAR_TRANSACTION) {
            const tranche = pieces.slice(i, i + MARQUAGE_PAR_TRANSACTION);
            await adminDb.runTransaction(async tx => {
                const refs = tranche.map(x => adminDb.collection(x.type === 'avoir' ? 'creditNotes' : 'invoices').doc(x.id));
                const lus = await tx.getAll(...refs);
                const deja = lus.find(d => (d.get('comptabilite') as { lotId?: string } | undefined)?.lotId);
                if (deja) throw new Error(`La pièce ${s(deja.get('invoiceNumber') ?? deja.get('creditNoteNumber'))} vient d'être exportée par un autre export : relancez l'export.`);
                refs.forEach(r => tx.update(r, { comptabilite: marque }));
            });
            faites.push(...tranche);
        }
    } catch (e) {
        await retirerMarquage(lotRef.id, faites).catch(() => undefined);
        await lotRef.update({ statut: 'abandonne' }).catch(() => undefined);
        throw e;
    }

    const contenu = encoder(genererFichier(p, a.map(x => x.piece), { lot: numero }), p.fichier.encodage);
    const nom = nomFichier(p, { societe, du: sel.du, au: sel.au, lot: numero, date: maintenant.slice(0, 10) });
    const fichier: NonNullable<LotExport['fichier']> = { nom, sha256: sha256(contenu), taille: contenu.length };
    try {
        const path = `exports-comptables/${numero.slice(4, 8)}/${numero}/${nom}`;
        await adminBucket().file(path).save(Buffer.from(contenu), { resumable: false, contentType: 'application/octet-stream', preconditionOpts: { ifGenerationMatch: 0 }, metadata: { metadata: { lot: numero, sha256: fichier.sha256 } } });
        fichier.path = path;
    } catch (err) {
        // Le lot reste valable : le fichier se régénère à l'identique depuis le profil figé sur le lot.
        console.error('Export comptable : archivage du fichier', err);
    }
    await lotRef.update({ statut: 'exporte', fichier });
    return { lot: { ...lot, statut: 'exporte', fichier }, fichier: { nom, base64: base64(contenu), encodage: p.fichier.encodage } };
}

// --- Lots ---

export async function listerLots(user: SessionUser): Promise<Omit<LotExport, 'profil'>[]> {
    const q = await adminDb.collection(LOTS).orderBy('creeLe', 'desc').limit(200).get();
    const lots = docs(q).map(d => { const { profil: _p, ...x } = d as unknown as LotExport; return x; });
    if (user.isAdmin || gardePerimetre(user).tout) return lots;
    return lots.filter(l => l.par === user.email);
}

/** Fichier d'un lot : l'archive, sinon régénéré depuis le profil figé (même contenu, même empreinte). */
export async function fichierDuLot(lotId: string, user: SessionUser): Promise<FichierExport> {
    const d = await adminDb.collection(LOTS).doc(lotId || '-').get();
    if (!d.exists) throw new Error('Lot introuvable.');
    const lot = { ...(d.data() as LotExport), id: d.id };
    if (!user.isAdmin && !gardePerimetre(user).tout && lot.par !== user.email) throw new Error('Lot hors de votre périmètre.');
    if (!lot.fichier || !lot.profil) throw new Error('Ce lot n\'a pas de fichier.');
    if (lot.fichier.path) {
        try {
            const [buf] = await adminBucket().file(lot.fichier.path).download();
            return { nom: lot.fichier.nom, base64: buf.toString('base64'), encodage: lot.profil.fichier.encodage };
        } catch (err) { console.error('Export comptable : lecture de l\'archive', err); }
    }
    const [f, a] = await Promise.all([lireParIds('invoices', lot.pieces.filter(x => x.type === 'facture').map(x => x.id)), lireParIds('creditNotes', lot.pieces.filter(x => x.type === 'avoir').map(x => x.id))]);
    const tous = [...f.values(), ...a.values()];
    const [clients, contrats, societes, originales] = await Promise.all([
        lireParIds('clients', tous.map(x => s(x.clientId))), lireParIds('contracts', tous.map(x => s(x.contractId))),
        adminDb.collection('companies').get().then(q => new Map(docs(q).map(x => [x.id, x]))),
        lireParIds('invoices', [...a.values()].flatMap(x => (x.originalInvoiceIds as string[] | undefined) ?? [])),
    ]);
    const src: Sources = { clients, contrats, societes, factures: originales };
    const pieces = lot.pieces.map(x => (x.type === 'avoir' ? a.get(x.id) : f.get(x.id))).filter((x): x is Doc => !!x)
        .map(x => versPiece(x, s(x.creditNoteNumber) ? 'avoir' : 'facture', src))
        .sort((x, y) => x.date.localeCompare(y.date) || x.numero.localeCompare(y.numero));
    const contenu = encoder(genererFichier(lot.profil, pieces, { lot: lot.numero }), lot.profil.fichier.encodage);
    return { nom: lot.fichier.nom, base64: base64(contenu), encodage: lot.profil.fichier.encodage };
}

/** Annulation d'un lot (administrateur) : pièces de nouveau exportables, annulation gardée sur les pièces et le lot. */
export async function annulerLot(lotId: string, motif: string, user: SessionUser): Promise<void> {
    if (!user.isAdmin) throw new Error('Réservé aux administrateurs.');
    if (!motif?.trim()) throw new Error('Motif de l\'annulation obligatoire.');
    const ref = adminDb.collection(LOTS).doc(lotId || '-');
    const d = await ref.get();
    if (!d.exists) throw new Error('Lot introuvable.');
    const lot = d.data() as LotExport;
    if (lot.statut !== 'exporte') throw new Error('Seul un lot exporté peut être annulé.');
    const annulation = { le: new Date().toISOString(), par: user.email, motif: motif.trim() };
    await retirerMarquage(d.id, lot.pieces, { annuleLe: annulation.le, annulePar: annulation.par, motif: annulation.motif });
    await ref.update({ statut: 'annule', annulation });
}
