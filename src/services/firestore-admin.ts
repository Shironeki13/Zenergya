import 'server-only';
import { figerAnalytique } from '@/services/analytique-admin';
import { Timestamp, FieldPath, type DocumentData, type Query } from 'firebase-admin/firestore';
import { dueDateFor, type PaymentTermLike } from '@/lib/billing/contract-billing';
import { toDay } from '@/lib/services/site-amounts';
import { adminDb } from '@/lib/firebase-admin';
import type { Activity, Client, Company, Contract, CreditNote, EInvoicingState, Index, IndexValue, Invoice, Site, Typology } from '@/lib/types';
import { numeroProforma } from '@/lib/billing/proforma';
import { canRecompute, canTransition, initialEInvoicingState, resolveEInvoicing, STATUS_LABELS } from '@/lib/einvoicing';

/**
 * Accès Firestore côté serveur (Admin SDK).
 * Équivalent serveur des fonctions de `firestore.ts`, qui elles utilisent le SDK client
 * et sont soumises aux règles de sécurité (donc inutilisables côté serveur sans utilisateur connecté).
 */

function convert(data: any): any {
    if (data === null || data === undefined) return data;
    if (data instanceof Timestamp) return data.toDate().toISOString();
    if (Array.isArray(data)) return data.map(convert);
    if (typeof data === 'object' && Object.prototype.toString.call(data) === '[object Object]') {
        const out: Record<string, any> = {};
        for (const [key, value] of Object.entries(data)) out[key] = convert(value);
        return out;
    }
    return data;
}

async function getDocument<T>(collectionName: string, id: string): Promise<T | null> {
    const snap = await adminDb.collection(collectionName).doc(id).get();
    if (!snap.exists) return null;
    return convert({ id: snap.id, ...snap.data() }) as T;
}

async function getCollection<T>(q: Query<DocumentData>): Promise<T[]> {
    const snap = await q.get();
    return snap.docs.map(d => convert({ id: d.id, ...d.data() }) as T);
}

// --- Lecture ---

export const getContract = (id: string) => getDocument<Contract>('contracts', id);
export const getClient = (id: string) => getDocument<Client>('clients', id);
export const getInvoice = (id: string) => getDocument<Invoice>('invoices', id);
export const getCreditNote = (id: string) => getDocument<CreditNote>('creditNotes', id);
export const getCompany = (id: string) => getDocument<Company>('companies', id);
export const getTypology = (id: string) => getDocument<Typology>('typologies', id);

export const getCompanies = () => getCollection<Company>(adminDb.collection('companies'));
export const getActivities = () => getCollection<Activity>(adminDb.collection('activities'));
export const getIndices = () => getCollection<Index>(adminDb.collection('indices'));
export const getIndexValues = () => getCollection<IndexValue>(adminDb.collection('indexValues'));

export const getSitesByClient = (clientId: string) =>
    getCollection<Site>(adminDb.collection('sites').where('clientId', '==', clientId));

export const getInvoicesByContract = (contractId: string) =>
    getCollection<Invoice>(adminDb.collection('invoices').where('contractId', '==', contractId));

export async function getInvoicesByIds(ids: string[]): Promise<Invoice[]> {
    if (ids.length === 0) return [];
    const results: Invoice[] = [];
    // Firestore limite les requêtes `in` à 30 valeurs.
    for (let i = 0; i < ids.length; i += 30) {
        const chunk = ids.slice(i, i + 30);
        results.push(...await getCollection<Invoice>(
            adminDb.collection('invoices').where(FieldPath.documentId(), 'in', chunk)
        ));
    }
    return results;
}

// --- Numérotation des factures et avoirs ---
//
// Obligations (art. 242 nonies A, annexe II du CGI) : numérotation unique, chronologique et continue, par société émettrice.
// - Le numéro est attribué dans la MÊME transaction que l'écriture de la facture / de l'avoir : pas de trou possible.
// - Un compteur par préfixe (code société + période) : chaque société a sa propre série.
// - Factures : {CODE}-{AAMM}-{NNNN} ; avoirs : {CODE}-AV{AAAA}-{NNNN}.

type NumberedKind = 'invoice' | 'creditNote';

const NUMBERING = {
    invoice: { collection: 'invoices', field: 'invoiceNumber' },
    creditNote: { collection: 'creditNotes', field: 'creditNoteNumber' },
} as const;

function numberPrefix(kind: NumberedKind, companyCode: string, issueDate: Date): string {
    const yyyy = issueDate.getFullYear().toString();
    const mm = String(issueDate.getMonth() + 1).padStart(2, '0');
    return kind === 'invoice' ? `${companyCode}-${yyyy.slice(-2)}${mm}-` : `${companyCode}-AV${yyyy}-`;
}

type PreparedSeries = { prefix: string; counterRef: FirebaseFirestore.DocumentReference; seed: number };

/**
 * Prépare une série de numérotation, HORS transaction.
 * Si son compteur n'existe pas encore (nouvelle période, ou données antérieures à ce mécanisme), on relève
 * le plus grand numéro déjà émis avec ce préfixe. Ce relevé reste exact jusqu'à la transaction : tout numéro
 * émis par l'application crée le compteur dans la même transaction, qui l'utilisera alors à la place.
 * (Faire cette recherche dans la transaction verrouillerait une plage de la collection et ferait échouer
 * les émissions simultanées.)
 */
export async function prepareSeries(kind: NumberedKind, companyCode: string, issueDate: Date): Promise<PreparedSeries> {
    const prefix = numberPrefix(kind, companyCode, issueDate);
    const { collection, field } = NUMBERING[kind];
    const counterRef = adminDb.collection('counters').doc(`${kind}_${encodeURIComponent(prefix)}`);

    let seed = 0;
    if (!(await counterRef.get()).exists) {
        const last = await adminDb.collection(collection)
            .where(field, '>=', prefix)
            .where(field, '<', prefix + '\uf8ff')
            .orderBy(field, 'desc')
            .limit(1)
            .get();
        seed = last.empty ? 0 : parseInt(String(last.docs[0].get(field)).slice(prefix.length), 10) || 0;
    }
    return { prefix, counterRef, seed };
}

/**
 * Réserve le numéro suivant dans une transaction (lecture du compteur uniquement ;
 * l'appelant écrit le compteur via `commit` et le document dans la même transaction).
 */
export async function reserveNumber(tx: FirebaseFirestore.Transaction, series: PreparedSeries) {
    const counterSnap = await tx.get(series.counterRef);
    const current = counterSnap.exists ? (counterSnap.get('current') as number) : series.seed;
    const next = current + 1;
    return {
        number: `${series.prefix}${String(next).padStart(4, '0')}`,
        commit: () => tx.set(series.counterRef, { current: next, prefix: series.prefix, updatedAt: Timestamp.now() }, { merge: true }),
    };
}

/**
 * Société émettrice d'une facture : celle du contrat, sinon celle du client,
 * sinon la seule société configurée. Refus explicite si elle ne peut pas être déterminée.
 */
/** Conditions de paiement applicables : celles du contrat, sinon celles du client ; null : délai légal par défaut. */
export async function resolvePaymentTerm(contract: Pick<Contract, 'paymentTermId'> | null, client: Pick<Client, 'paymentTermId'> | null): Promise<PaymentTermLike | null> {
    const id = contract?.paymentTermId || client?.paymentTermId;
    if (!id) return null;
    const snap = await adminDb.collection('paymentTerms').doc(id).get();
    if (!snap.exists) throw new Error('Conditions de paiement introuvables (paramétrage).');
    return snap.data() as PaymentTermLike;
}

export async function resolveIssuingCompany(contract: Contract | null, client: Client | null): Promise<Company> {
    const companyId = contract?.companyId || client?.companyId;
    if (companyId) {
        const company = await getCompany(companyId);
        if (!company) throw new Error(`Société émettrice introuvable (ID : ${companyId}).`);
        return company;
    }
    const companies = await getCompanies();
    if (companies.length === 1) return companies[0];
    if (companies.length === 0) throw new Error("Aucune société n'est configurée dans les paramètres.");
    throw new Error("Impossible de déterminer la société émettrice : renseignez la société du client ou du contrat.");
}

export function assertCompanyCode(company: Company) {
    if (!company.code?.trim()) {
        throw new Error(`La société « ${company.name} » n'a pas de code : il est nécessaire pour numéroter ses factures.`);
    }
}

// --- Facturation électronique (RFE) ---

/**
 * État de transmission électronique d'une facture / d'un avoir, calculé à partir de la configuration
 * du client, de sa typologie, du contrat et de la société émettrice au moment de l'émission.
 */
export async function computeEInvoicingState(params: { clientId: string; contractId?: string; company: Company; documentDate: string; purchaseOrderNumber?: string; siteId?: string }): Promise<EInvoicingState | undefined> {
    const client = await getClient(params.clientId);
    if (!client) return undefined;
    const [typology, contract] = await Promise.all([
        client.typologyId ? getTypology(client.typologyId) : Promise.resolve(null),
        params.contractId ? getContract(params.contractId) : Promise.resolve(null),
    ]);
    return initialEInvoicingState(resolveEInvoicing({
        client, typology, contract, company: params.company, documentDate: params.documentDate, purchaseOrderNumber: params.purchaseOrderNumber, siteId: params.siteId,
    }));
}

export type EInvoicingKind = 'invoice' | 'creditNote';
const EINVOICING_COLLECTIONS: Record<EInvoicingKind, string> = { invoice: 'invoices', creditNote: 'creditNotes' };

/**
 * Change le statut de transmission (transitions contrôlées : voir ALLOWED_TRANSITIONS).
 * Les documents sans état figé (antérieurs à la RFE) sont d'abord calculés.
 */
export async function setEInvoicingStatus(
    kind: EInvoicingKind, id: string, status: EInvoicingState['status'],
    meta: { by: string; platformReference?: string; comment?: string },
): Promise<EInvoicingState> {
    if (!(await getEInvoicingDoc(kind, id))?.einvoicing) await recomputeEInvoicingState(kind, id);
    const ref = adminDb.collection(EINVOICING_COLLECTIONS[kind]).doc(id);
    return adminDb.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const current = snap.get('einvoicing') as EInvoicingState | undefined;
        if (!current) throw new Error('Document introuvable ou sans état de transmission.');
        if (!canTransition(current.status, status)) {
            throw new Error(`Passage de « ${STATUS_LABELS[current.status]} » à « ${STATUS_LABELS[status]} » non autorisé.`);
        }
        const next: EInvoicingState = {
            ...current,
            status,
            statusAt: new Date().toISOString(),
            statusBy: meta.by,
            ...(meta.platformReference !== undefined && { platformReference: meta.platformReference }),
            ...(meta.comment !== undefined && { comment: meta.comment }),
        };
        tx.update(ref, { einvoicing: next });
        return next;
    });
}

async function getEInvoicingDoc(kind: EInvoicingKind, id: string) {
    return kind === 'invoice' ? getInvoice(id) : getCreditNote(id);
}

/**
 * Recalcule l'adressage et le canal (après correction de la fiche client ou du contrat), tant que le document
 * n'a pas été transmis. Un document rejeté le reste ; les références de plateforme et commentaires sont conservés.
 */
export async function recomputeEInvoicingState(kind: EInvoicingKind, id: string): Promise<EInvoicingState | undefined> {
    const record = await getEInvoicingDoc(kind, id);
    if (!record) throw new Error('Document introuvable.');
    if (kind === 'invoice' && (record as Invoice).status === 'proforma') throw new Error("Un proforma n'est pas transmis.");
    if (!canRecompute(record.einvoicing)) throw new Error('Document déjà transmis : adressage figé.');

    const company = record.companyId
        ? await getCompany(record.companyId)
        : await resolveIssuingCompany(await getContract(record.contractId), await getClient(record.clientId));
    if (!company) throw new Error('Société émettrice introuvable.');
    const computed = await computeEInvoicingState({ clientId: record.clientId, contractId: record.contractId, company, documentDate: record.date, siteId: (record as Invoice).siteId });
    if (!computed) throw new Error('Client introuvable.');

    const previous = record.einvoicing;
    const next: EInvoicingState = {
        ...computed,
        ...(previous?.status === 'rejected' && computed.status === 'to_send' && { status: 'rejected' as const }),
        ...(previous?.platformReference && { platformReference: previous.platformReference }),
        ...(previous?.comment && { comment: previous.comment }),
        ...(previous?.statusAt && { statusAt: previous.statusAt, statusBy: previous.statusBy }),
    };
    const ref = adminDb.collection(EINVOICING_COLLECTIONS[kind]).doc(id);
    await adminDb.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if ((snap.get('einvoicing') as EInvoicingState | undefined)?.status === 'sent') {
            throw new Error('Document transmis entre-temps : adressage figé.');
        }
        tx.update(ref, { einvoicing: next });
    });
    return next;
}

// --- Factures ---

type NewInvoice = Omit<Invoice, 'id' | 'invoiceNumber' | 'companyId' | 'issuedAt' | 'pdf' | 'einvoicing'>;

function toInvoiceDoc(data: NewInvoice) {
    return {
        ...data,
        date: new Date(data.date),
        dueDate: new Date(data.dueDate),
        periodStartDate: data.periodStartDate ? new Date(data.periodStartDate) : undefined,
        periodEndDate: data.periodEndDate ? new Date(data.periodEndDate) : undefined,
    };
}

/**
 * Crée une facture. Hors proforma, le numéro est attribué dans la même transaction que l'écriture.
 */
/** Verrou optimiste de facturation : la facture n'est écrite que si le contrat n'a pas été facturé entre-temps. */
export type BillingGuard = { contractId: string; billingVersion: number };

async function checkBillingGuard(tx: FirebaseFirestore.Transaction, guard: BillingGuard) {
    const ref = adminDb.collection('contracts').doc(guard.contractId);
    const snap = await tx.get(ref);
    if (Number(snap.get('billingVersion') ?? 0) !== guard.billingVersion) {
        throw new Error('Ce contrat vient d\'être facturé par ailleurs : relancez la facturation pour repartir de son état à jour.');
    }
    return () => tx.update(ref, { billingVersion: guard.billingVersion + 1 });
}

/**
 * Crée une facture. Hors proforma, le numéro est attribué dans la même transaction que l'écriture. Avec un verrou
 * de facturation, la facture est refusée si le contrat a été facturé depuis la préparation (pas de double facture).
 */
export async function createInvoice(data: NewInvoice, company: Company, guard?: BillingGuard): Promise<{ id: string; invoiceNumber?: string }> {
    const ref = adminDb.collection('invoices').doc();
    const doc = { ...toInvoiceDoc(data), companyId: company.id };

    if (data.status === 'proforma') {
        // Référence propre au proforma, tirée au hasard : aucun compteur de facture consommé.
        Object.assign(doc, { proformaNumber: numeroProforma() });
        if (!guard) {
            await ref.set(doc);
        } else {
            await adminDb.runTransaction(async (tx) => {
                const bump = await checkBillingGuard(tx, guard);
                tx.set(ref, doc);
                bump();
            });
        }
        return { id: ref.id };
    }

    assertCompanyCode(company);
    const issuedAt = new Date();
    const series = await prepareSeries('invoice', company.code, issuedAt);
    const einvoicing = await computeEInvoicingState({ clientId: data.clientId, contractId: data.contractId, company, documentDate: data.date, siteId: data.siteId });
    const invoiceNumber = await adminDb.runTransaction(async (tx) => {
        // Lectures avant écritures : verrou du contrat, puis compteur de numérotation.
        const bump = guard ? await checkBillingGuard(tx, guard) : undefined;
        const reserved = await reserveNumber(tx, series);
        reserved.commit();
        tx.set(ref, { ...doc, invoiceNumber: reserved.number, issuedAt, einvoicing });
        bump?.();
        return reserved.number;
    });
    return { id: ref.id, invoiceNumber };
}

/**
 * Transforme un proforma en facture définitive : numéro attribué, date d'émission = aujourd'hui.
 */
export async function convertProformaToInvoice(invoiceId: string): Promise<string> {
    const ref = adminDb.collection('invoices').doc(invoiceId);
    const proforma = await getInvoice(invoiceId);
    if (!proforma) throw new Error('Facture introuvable.');
    if (proforma.status !== 'proforma') throw new Error("Cette facture n'est pas un proforma.");
    // Le proforma devient une facture : les codes analytiques de son contrat sont figés.
    if (proforma.contractId) await figerAnalytique(proforma.contractId).catch(() => undefined);

    const [contract, client] = await Promise.all([
        proforma.contractId ? getContract(proforma.contractId) : Promise.resolve(null),
        getClient(proforma.clientId),
    ]);
    const company = proforma.companyId ? await getCompany(proforma.companyId) : await resolveIssuingCompany(contract, client);
    // Échéance recalculée à partir de la date d'émission, selon les conditions de paiement du contrat ou du client.
    const term = await resolvePaymentTerm(contract, client);
    if (!company) throw new Error('Société émettrice introuvable.');
    assertCompanyCode(company);
    const issuedAt = new Date();
    const series = await prepareSeries('invoice', company.code, issuedAt);
    const einvoicing = await computeEInvoicingState({
        clientId: proforma.clientId, contractId: proforma.contractId, company, documentDate: issuedAt.toISOString(), siteId: proforma.siteId,
    });

    return adminDb.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists || snap.get('status') !== 'proforma') {
            throw new Error('Ce proforma a déjà été converti ou supprimé.');
        }
        const reserved = await reserveNumber(tx, series);
        const day = toDay(issuedAt)!;
        const date = new Date(day);
        const dueDate = new Date(dueDateFor(day, term));

        reserved.commit();
        tx.update(ref, {
            invoiceNumber: reserved.number,
            status: 'due',
            companyId: company.id,
            date,
            dueDate,
            issuedAt,
            einvoicing,
        });
        return reserved.number;
    });
}

// --- Avoirs ---

type NewCreditNote = Omit<CreditNote, 'id' | 'creditNoteNumber' | 'companyId' | 'pdf' | 'einvoicing'>;

/**
 * Crée un avoir annulant des factures, en une seule transaction :
 * relecture des factures, contrôle de leur statut, numérotation, écriture de l'avoir et annulation des factures.
 * `build` construit le contenu de l'avoir à partir des factures relues dans la transaction.
 */
export async function createCreditNote(
    invoiceIds: string[],
    build: (invoices: Invoice[]) => NewCreditNote,
    options: { interne?: boolean } = {},
): Promise<{ id: string; creditNoteNumber: string }> {
    const uniqueIds = [...new Set(invoiceIds)];
    if (uniqueIds.length === 0) throw new Error('Aucun ID de facture fourni.');

    // Société émettrice déterminée hors transaction (lecture des paramètres).
    const first = await getInvoice(uniqueIds[0]);
    if (!first) throw new Error('Aucune facture correspondante trouvée.');
    const company = first.companyId
        ? await getCompany(first.companyId)
        : await resolveIssuingCompany(await getContract(first.contractId), await getClient(first.clientId));
    if (!company) throw new Error('Société émettrice introuvable.');
    assertCompanyCode(company);

    const creditNoteRef = adminDb.collection('creditNotes').doc();
    const refs = uniqueIds.map(id => adminDb.collection('invoices').doc(id));
    const issuedAt = new Date();
    const series = await prepareSeries('creditNote', company.code, issuedAt);
    const calcule = await computeEInvoicingState({
        clientId: first.clientId, contractId: first.contractId, company, documentDate: issuedAt.toISOString(), siteId: first.siteId,
    });
    // Avoir interne : annule une facture que le client n'a jamais reçue (rejet de la plateforme) ; jamais transmis.
    const einvoicing = options.interne && calcule
        ? { ...calcule, status: 'not_applicable' as const, blocking: [], comment: 'Avoir interne : facture d\'origine rejetée par la plateforme, non transmis.' }
        : calcule;

    const creditNoteNumber = await adminDb.runTransaction(async (tx) => {
        const snaps = await tx.getAll(...refs);
        const missing = snaps.filter(s => !s.exists).map(s => s.id);
        if (missing.length) throw new Error(`Factures introuvables : ${missing.join(', ')}.`);

        const invoices = snaps.map(s => convert({ id: s.id, ...s.data() }) as Invoice);
        const otherCompany = invoices.find(inv => inv.companyId && inv.companyId !== company.id);
        if (otherCompany) {
            throw new Error(`Toutes les factures doivent être émises par la même société (${otherCompany.invoiceNumber || otherCompany.id}).`);
        }
        const creditNote = build(invoices);

        const reserved = await reserveNumber(tx, series);
        reserved.commit();
        tx.set(creditNoteRef, {
            ...creditNote,
            creditNoteNumber: reserved.number,
            companyId: company.id,
            date: new Date(creditNote.date),
            issuedAt,
            einvoicing,
        });
        for (const ref of refs) {
            tx.update(ref, { status: 'cancelled', cancelledByCreditNoteId: creditNoteRef.id });
        }
        return reserved.number;
    });

    return { id: creditNoteRef.id, creditNoteNumber };
}

/**
 * Avoir de régularisation (P1) : un avoir partiel qui **n'annule pas** les factures qu'il cite (factures d'acompte),
 * numéroté dans la même transaction que son écriture, et refusé si le contrat a été facturé depuis la préparation.
 */
export async function createRegularisationCreditNote(data: NewCreditNote, company: Company, guard: BillingGuard): Promise<{ id: string; creditNoteNumber: string }> {
    assertCompanyCode(company);
    const ref = adminDb.collection('creditNotes').doc();
    const issuedAt = new Date();
    const series = await prepareSeries('creditNote', company.code, issuedAt);
    const einvoicing = await computeEInvoicingState({ clientId: data.clientId, contractId: data.contractId, company, documentDate: issuedAt.toISOString() });
    const creditNoteNumber = await adminDb.runTransaction(async (tx) => {
        const bump = await checkBillingGuard(tx, guard);
        const reserved = await reserveNumber(tx, series);
        reserved.commit();
        tx.set(ref, { ...data, creditNoteNumber: reserved.number, companyId: company.id, date: new Date(data.date), issuedAt, einvoicing });
        bump();
        return reserved.number;
    });
    return { id: ref.id, creditNoteNumber };
}

// --- Indices ---

export async function createIndex(data: Omit<Index, 'id'>): Promise<Index> {
    const ref = await adminDb.collection('indices').add(data);
    return { id: ref.id, ...data };
}

export async function updateIndex(id: string, data: Partial<Omit<Index, 'id'>>) {
    await adminDb.collection('indices').doc(id).update(data);
}

export async function createIndexValue(data: Omit<IndexValue, 'id'>) {
    const existing = await adminDb.collection('indexValues')
        .where('indexId', '==', data.indexId)
        .where('period', '==', data.period)
        .limit(1)
        .get();
    if (!existing.empty) {
        throw new Error(`Une valeur existe déjà pour l'indice ${data.indexId} sur la période ${data.period}`);
    }
    const valueData = { ...data, lastUpdated: new Date().toISOString() };
    const ref = await adminDb.collection('indexValues').add(valueData);
    return { id: ref.id, ...valueData };
}

export async function updateIndexValue(id: string, data: Partial<Omit<IndexValue, 'id'>>) {
    await adminDb.collection('indexValues').doc(id).update({ ...data, lastUpdated: new Date().toISOString() });
}
