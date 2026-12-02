import { AsyncLocalStorage } from 'node:async_hooks';
import { CollectionReference, DocumentReference, FieldPath, Firestore, Timestamp, Transaction, WriteBatch, type DocumentData } from 'firebase-admin/firestore';
import { SESSION_COOKIE } from '@/lib/auth/constants';
import { COLLECTIONS_JOURNALISEES, EXCLUES_DU_MARQUAGE, ecartChamps, valeurLisible, type EntreeJournal } from '@/lib/audit/journal';

/**
 * Traçabilité des écritures Firestore (serveur), posée une seule fois sur le SDK Admin :
 * - chaque document écrit reçoit `createdAt` / `createdBy` (création) et `updatedAt` / `updatedBy` (chaque écriture),
 *   sauf si l'écriture les fournit déjà ; dates ISO du serveur, auteur = e-mail de l'utilisateur de la requête ;
 * - les collections sensibles (lib/audit/journal) ont en plus un **journal** : une entrée par création, modification
 *   (champs avant → après ; « avant » inconnu pour les lots et transactions) ou suppression, conservée 3 ans
 *   (`expireAt`, à déclarer en règle TTL dans Firestore).
 *
 * Auteur : déclaré par le code (`avecActeur('import', …)` : imports, scripts), sinon celui de la requête en cours
 * (noté par `noterActeurRequete` à la vérification de la session, ou lu dans le cookie de session), sinon « système ».
 */

type Store = { acteur: string; journal?: (EntreeJournal | null)[]; direct?: boolean };
const als = new AsyncLocalStorage<Store>();

/** Exécute `f` avec un auteur déclaré (imports, synchronisations, scripts, écritures au nom d'un utilisateur). */
export function avecActeur<T>(acteur: string, f: () => T): T {
    return als.run({ acteur }, f);
}

// Contexte de requête de Next.js (lisible sans attente) : l'auteur y est noté à la vérification de la session.
type Porteur = { getStore(): object | undefined };
let requete: Porteur | null = null;
try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    requete = require('next/dist/server/app-render/work-unit-async-storage.external').workUnitAsyncStorage as Porteur;
} catch { requete = null; }
const parRequete = new WeakMap<object, string>();

/** Note l'auteur de la requête en cours (appelé quand la session est vérifiée). */
export function noterActeurRequete(email: string | null | undefined): void {
    const r = requete?.getStore();
    if (r && email) parRequete.set(r, email);
}

/** Auteur connu sans attente : déclaré, sinon celui de la requête ; null s'il faut le chercher. */
function acteurImmediat(): string | null {
    const s = als.getStore();
    if (s) return s.acteur;
    const r = requete?.getStore();
    return (r && parRequete.get(r)) ?? null;
}

const cache = new Map<string, { email: string; jusqua: number }>();
let verifier: ((cookie: string) => Promise<string | null>) | null = null;

/** Auteur de l'écriture en cours (avec, au besoin, lecture du cookie de session). */
export async function acteurCourant(): Promise<string> {
    const immediat = acteurImmediat();
    if (immediat) return immediat;
    try {
        const { cookies } = await import('next/headers');
        const cookie = (await cookies()).get(SESSION_COOKIE)?.value;
        if (!cookie || !verifier) return 'système';
        const c = cache.get(cookie);
        if (c && c.jusqua > Date.now()) return c.email;
        const email = await verifier(cookie);
        if (cache.size > 500) cache.clear();
        cache.set(cookie, { email: email ?? 'système', jusqua: Date.now() + 60_000 });
        noterActeurRequete(email);
        return email ?? 'système';
    } catch {
        // Hors requête (scripts, tests, tâches planifiées).
        return 'système';
    }
}

const maintenant = () => new Date().toISOString();
const collectionDe = (ref: DocumentReference) => ref.path.split('/')[0];
const marque = (ref: DocumentReference) => !EXCLUES_DU_MARQUAGE.has(collectionDe(ref));
const journalisee = (ref: DocumentReference) => COLLECTIONS_JOURNALISEES.has(collectionDe(ref)) && ref.path.split('/').length === 2;
const objet = (d: unknown): d is DocumentData => !!d && typeof d === 'object' && !Array.isArray(d) && !(d instanceof FieldPath);
const fusionDe = (options: unknown) => !!options && typeof options === 'object' && ('merge' in options || 'mergeFields' in options);

/** Données marquées : modification (updatedAt/By), et création (createdAt/By, ou celles du document existant). */
function marquer(data: DocumentData, acteur: string, creation: boolean, avant?: DocumentData | null): DocumentData {
    const t = maintenant();
    return {
        ...data,
        ...(creation && { createdAt: data.createdAt ?? avant?.createdAt ?? t, createdBy: data.createdBy ?? avant?.createdBy ?? acteur }),
        updatedAt: data.updatedAt ?? t,
        updatedBy: data.updatedBy ?? acteur,
    };
}

function entree(ref: DocumentReference, action: EntreeJournal['action'], acteur: string, avant: DocumentData | null | undefined, data: DocumentData | null, partiel: boolean): EntreeJournal | null {
    const champs = action === 'suppression'
        ? (avant ? { _objet: { avant: valeurLisible(avant.name ?? avant.label ?? avant.code ?? avant.contractNumber ?? ref.id), apres: null } } : {})
        : ecartChamps(avant ?? null, data ?? {}, partiel);
    if (action === 'modification' && !Object.keys(champs).length) return null;
    return { collection: collectionDe(ref), docId: ref.id, action, par: acteur, le: maintenant(), champs };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Fn = (...a: any[]) => any;
const O = {
    set: DocumentReference.prototype.set, update: DocumentReference.prototype.update, create: DocumentReference.prototype.create,
    delete: DocumentReference.prototype.delete, add: CollectionReference.prototype.add,
    bSet: WriteBatch.prototype.set, bUpdate: WriteBatch.prototype.update, bCreate: WriteBatch.prototype.create, bDelete: WriteBatch.prototype.delete, bCommit: WriteBatch.prototype.commit,
    tSet: Transaction.prototype.set, tUpdate: Transaction.prototype.update, tCreate: Transaction.prototype.create, tDelete: Transaction.prototype.delete,
    run: Firestore.prototype.runTransaction,
} as unknown as Record<string, Fn>;

/** Écrit les entrées du journal (méthodes d'origine : ni marquage ni journal du journal). Ne fait jamais échouer l'écriture. */
async function ecrireJournal(db: Firestore, entrees: (EntreeJournal | null)[]): Promise<void> {
    const liste = entrees.filter((e): e is EntreeJournal => !!e);
    if (!liste.length) return;
    const expire = Timestamp.fromMillis(Date.now() + 3 * 365 * 86_400_000);
    try {
        for (let i = 0; i < liste.length; i += 400) {
            const b = db.batch();
            for (const e of liste.slice(i, i + 400)) O.bSet.call(b, db.collection('journal').doc(), { ...e, expireAt: expire });
            await O.bCommit.call(b);
        }
    } catch (err) {
        console.error('Journal des modifications :', err);
    }
}

const lire = async (ref: DocumentReference) => (await ref.get()).data() ?? null;
type AvecJournal = { __journal?: (EntreeJournal | null)[] };
const journalDuLot = (b: WriteBatch) => ((b as unknown as AvecJournal).__journal ??= []);

/** Écriture directe : le SDK passe par un lot interne, qui ne doit pas journaliser une seconde fois. */
const interne = <T>(acteur: string, f: () => T): T => als.run({ acteur, direct: true }, f);
/** Appel imbriqué d'une écriture déjà tracée (`add` passe par `create`). */
const dejaTrace = () => !!als.getStore()?.direct;

let installe = false;

/** Installe la traçabilité sur le SDK Admin (une fois). `verif` : e-mail d'un cookie de session (null : invalide). */
export function installerTrace(verif: (cookie: string) => Promise<string | null>): void {
    verifier = verif;
    if (installe) return;
    installe = true;

    // --- Écritures directes : auteur résolu, état d'avant lu pour le journal ---
    DocumentReference.prototype.set = async function (this: DocumentReference, data: DocumentData, options?: unknown) {
        if (!objet(data) || !marque(this) || dejaTrace()) return O.set.call(this, data, options);
        const acteur = await acteurCourant();
        const fusion = fusionDe(options);
        // État d'avant : garder la date de création (écrasement comme fusion) et alimenter le journal.
        const avant = await lire(this).catch(() => null);
        const r = await interne(acteur, () => O.set.call(this, marquer(data, acteur, !fusion || !avant, avant), options));
        if (journalisee(this)) await ecrireJournal(this.firestore, [entree(this, avant ? 'modification' : 'creation', acteur, avant, data, fusion || !avant)]);
        return r;
    } as typeof DocumentReference.prototype.set;

    DocumentReference.prototype.update = async function (this: DocumentReference, data: unknown, ...rest: unknown[]) {
        if (!objet(data) || rest.length || !marque(this) || dejaTrace()) return O.update.call(this, data, ...rest);
        const acteur = await acteurCourant();
        const avant = journalisee(this) ? await lire(this).catch(() => null) : null;
        const r = await interne(acteur, () => O.update.call(this, marquer(data, acteur, false)));
        if (journalisee(this)) await ecrireJournal(this.firestore, [entree(this, 'modification', acteur, avant, data, true)]);
        return r;
    } as typeof DocumentReference.prototype.update;

    DocumentReference.prototype.create = async function (this: DocumentReference, data: DocumentData) {
        if (!objet(data) || !marque(this) || dejaTrace()) return O.create.call(this, data);
        const acteur = await acteurCourant();
        const r = await interne(acteur, () => O.create.call(this, marquer(data, acteur, true)));
        if (journalisee(this)) await ecrireJournal(this.firestore, [entree(this, 'creation', acteur, null, data, true)]);
        return r;
    } as typeof DocumentReference.prototype.create;

    DocumentReference.prototype.delete = async function (this: DocumentReference, ...a: unknown[]) {
        if (!journalisee(this) || dejaTrace()) return O.delete.call(this, ...a);
        const acteur = await acteurCourant();
        const avant = await lire(this).catch(() => null);
        const r = await interne(acteur, () => O.delete.call(this, ...a));
        if (avant) await ecrireJournal(this.firestore, [entree(this, 'suppression', acteur, avant, null, false)]);
        return r;
    } as typeof DocumentReference.prototype.delete;

    CollectionReference.prototype.add = async function (this: CollectionReference, data: DocumentData) {
        if (!objet(data) || EXCLUES_DU_MARQUAGE.has(this.path.split('/')[0])) return O.add.call(this, data);
        const acteur = await acteurCourant();
        const ref = await interne(acteur, () => O.add.call(this, marquer(data, acteur, true))) as DocumentReference;
        if (journalisee(ref)) await ecrireJournal(this.firestore, [entree(ref, 'creation', acteur, null, data, true)]);
        return ref;
    } as typeof CollectionReference.prototype.add;

    // --- Lots : marqués à l'ajout (auteur connu sans attente) ; journal écrit après l'envoi ---
    // Sans lecture préalable : un `set` sans fusion compte comme création, un `set` fusionné comme modification.
    // Transactions et écritures directes s'appuient sur un lot interne : elles tiennent leur journal elles-mêmes.
    const enTransaction = () => { const st = als.getStore(); return !!st?.journal || !!st?.direct; };
    const acteurLot = () => acteurImmediat() ?? 'système';
    const noteLot = (b: WriteBatch, e: EntreeJournal | null) => { if (!enTransaction()) journalDuLot(b).push(e); };
    WriteBatch.prototype.set = function (this: WriteBatch, ref: DocumentReference, data: DocumentData, options?: unknown) {
        if (objet(data) && marque(ref)) {
            const fusion = fusionDe(options);
            if (journalisee(ref)) noteLot(this, entree(ref, fusion ? 'modification' : 'creation', acteurLot(), null, data, true));
            data = marquer(data, acteurLot(), !fusion);
        }
        return O.bSet.call(this, ref, data, options);
    } as typeof WriteBatch.prototype.set;
    WriteBatch.prototype.update = function (this: WriteBatch, ref: DocumentReference, data: unknown, ...rest: unknown[]) {
        if (objet(data) && !rest.length && marque(ref)) {
            if (journalisee(ref)) noteLot(this, entree(ref, 'modification', acteurLot(), null, data, true));
            data = marquer(data, acteurLot(), false);
        }
        return O.bUpdate.call(this, ref, data, ...rest);
    } as typeof WriteBatch.prototype.update;
    WriteBatch.prototype.create = function (this: WriteBatch, ref: DocumentReference, data: DocumentData) {
        if (objet(data) && marque(ref)) {
            if (journalisee(ref)) noteLot(this, entree(ref, 'creation', acteurLot(), null, data, true));
            data = marquer(data, acteurLot(), true);
        }
        return O.bCreate.call(this, ref, data);
    } as typeof WriteBatch.prototype.create;
    WriteBatch.prototype.delete = function (this: WriteBatch, ref: DocumentReference, ...a: unknown[]) {
        if (journalisee(ref)) noteLot(this, entree(ref, 'suppression', acteurLot(), null, null, false));
        return O.bDelete.call(this, ref, ...a);
    } as typeof WriteBatch.prototype.delete;
    WriteBatch.prototype.commit = async function (this: WriteBatch) {
        const journal = journalDuLot(this).splice(0);
        const r = await O.bCommit.call(this);
        await ecrireJournal((this as unknown as { _firestore: Firestore })._firestore, journal);
        return r;
    } as typeof WriteBatch.prototype.commit;

    // --- Transactions : auteur résolu au démarrage ; journal (valeurs écrites) après la validation ---
    Firestore.prototype.runTransaction = async function <T>(this: Firestore, f: (tx: Transaction) => Promise<T>, options?: unknown): Promise<T> {
        const store: Store = { acteur: await acteurCourant(), journal: [] };
        const r = await als.run(store, () => O.run.call(this, (tx: Transaction) => { store.journal = []; return f(tx); }, options) as Promise<T>);
        await ecrireJournal(this, store.journal ?? []);
        return r;
    } as typeof Firestore.prototype.runTransaction;
    const noteTx = (ref: DocumentReference, action: EntreeJournal['action'], data: DocumentData | null) => {
        const s = als.getStore();
        if (s?.journal && journalisee(ref)) s.journal.push(entree(ref, action, s.acteur, null, data, true));
    };
    // Les transactions écrivent par leur lot interne (déjà marqué) : ici, seulement le journal.
    Transaction.prototype.set = function (this: Transaction, ref: DocumentReference, data: DocumentData, options?: unknown) {
        if (objet(data) && marque(ref)) noteTx(ref, fusionDe(options) ? 'modification' : 'creation', data);
        return O.tSet.call(this, ref, data, options);
    } as typeof Transaction.prototype.set;
    Transaction.prototype.update = function (this: Transaction, ref: DocumentReference, data: unknown, ...rest: unknown[]) {
        if (objet(data) && !rest.length && marque(ref)) noteTx(ref, 'modification', data);
        return O.tUpdate.call(this, ref, data, ...rest);
    } as typeof Transaction.prototype.update;
    Transaction.prototype.create = function (this: Transaction, ref: DocumentReference, data: DocumentData) {
        if (objet(data) && marque(ref)) noteTx(ref, 'creation', data);
        return O.tCreate.call(this, ref, data);
    } as typeof Transaction.prototype.create;
    Transaction.prototype.delete = function (this: Transaction, ref: DocumentReference, ...a: unknown[]) {
        noteTx(ref, 'suppression', null);
        return O.tDelete.call(this, ref, ...a);
    } as typeof Transaction.prototype.delete;
}
