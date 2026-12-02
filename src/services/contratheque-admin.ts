import { randomUUID } from 'crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { classerDocuments, montantPrestations, type Categorie, type DocContratheque, type MontantPrestations } from '@/lib/contrats/contratheque';
import { reglageRevision, revisionAt, revisionConfig, revisionInForce } from '@/lib/billing/revision';
import { toDay } from '@/lib/services/site-amounts';
import type { Index, IndexValue, RevisionRule } from '@/lib/types';
import type { AnnexeContrat } from '@/lib/types';

/** Contrathèque (serveur) : documents d'un contrat classés par typologie ; annexes ajoutées par un administrateur. */

export type DocumentsContrat = { categories: Record<Categorie, DocContratheque[]>; total: number };

const parContrat = async (coll: string, contractId: string) =>
    (await adminDb.collection(coll).where('contractId', '==', contractId).get()).docs.map(d => ({ id: d.id, ...d.data() }) as never);

export async function documentsContrat(contractId: string): Promise<DocumentsContrat> {
    const snap = await adminDb.collection('contracts').doc(contractId).get();
    if (!snap.exists) throw new Error('Contrat introuvable.');
    const [amendments, renewals, terminations, trusteeChanges, beChanges] = await Promise.all(
        ['amendments', 'renewals', 'terminations', 'trusteeChanges', 'beChanges'].map(c => parContrat(c, contractId)));
    const categories = classerDocuments(snap.data() as never, { amendments, renewals, terminations, trusteeChanges, beChanges });
    return { categories, total: Object.values(categories).reduce((t, l) => t + l.length, 0) };
}

const URL_VALIDE = /^https?:\/\/\S+$/;

export async function ajouterAnnexe(contractId: string, a: { nom: string; categorie?: string; url: string; fichier?: string }, par: string): Promise<AnnexeContrat> {
    const nom = String(a.nom ?? '').trim().slice(0, 150);
    if (!nom) throw new Error('Nom du document obligatoire.');
    if (!URL_VALIDE.test(String(a.url ?? ''))) throw new Error('Adresse du document invalide.');
    const ref = adminDb.collection('contracts').doc(contractId);
    if (!(await ref.get()).exists) throw new Error('Contrat introuvable.');
    const annexe: AnnexeContrat = {
        id: randomUUID(), nom, url: a.url, ajoutePar: par, ajouteLe: new Date().toISOString(),
        ...(a.categorie?.trim() && { categorie: a.categorie.trim().slice(0, 60) }), ...(a.fichier && { fichier: String(a.fichier).slice(0, 200) }),
    };
    await ref.update({ annexes: FieldValue.arrayUnion(annexe) });
    return annexe;
}

export async function retirerAnnexe(contractId: string, annexeId: string): Promise<void> {
    const ref = adminDb.collection('contracts').doc(contractId);
    await adminDb.runTransaction(async tx => {
        const s = await tx.get(ref);
        if (!s.exists) throw new Error('Contrat introuvable.');
        const annexes = (s.get('annexes') ?? []) as AnnexeContrat[];
        if (!annexes.some(x => x.id === annexeId)) throw new Error('Annexe introuvable.');
        tx.update(ref, { annexes: annexes.filter(x => x.id !== annexeId) });
    });
}

/**
 * Montant annuel HT des prestations en vigueur des contrats actifs, au prix révisé du jour (même calcul que la
 * facturation : règle de la prestation, sinon celle de son activité sur le contrat ; indices en vigueur). `clients` :
 * clients du périmètre (null : tous).
 */
export async function montantReviseContratheque(clients: Set<string> | null, aujourdhui: string): Promise<MontantPrestations> {
    const docs = <T,>(snap: FirebaseFirestore.QuerySnapshot) => snap.docs.map(d => ({ id: d.id, ...d.data() }) as T);
    const [contratsSnap, servicesSnap, activities, rules, indices, values] = await Promise.all([
        adminDb.collection('contracts').get(), adminDb.collection('services').get(), adminDb.collection('activities').get(),
        adminDb.collection('revisionRules').get(), adminDb.collection('indices').get(), adminDb.collection('indexValues').get(),
    ]);
    type C = { id: string; clientId: string; status?: string; validationStatus?: string; endDate?: unknown; startDate?: unknown; revisions?: never };
    const contrats = docs<C>(contratsSnap).filter(c => !clients || clients.has(c.clientId));
    const ids = new Set(contrats.map(c => c.id));
    const services = docs<{ id: string; contractId: string; activityId?: string; price?: number; isActive?: boolean; startDate?: unknown; endDate?: unknown; p1Mode?: string }>(servicesSnap).filter(x => ids.has(x.contractId));
    const [r, ix, iv] = [docs<RevisionRule>(rules), docs<Index>(indices), docs<IndexValue>(values)];
    return montantPrestations(contrats, services, activities.docs.map(d => ({ id: d.id, code: String(d.get('code') ?? '') })), aujourdhui, (x, c) => {
        const debut = toDay(c.startDate);
        const config = debut ? revisionConfig(reglageRevision(x as never, c.revisions) ?? {}, debut, r) : null;
        if (!config) return 1;
        if ('error' in config) return null;
        const date = revisionInForce(config, aujourdhui);
        if (!date) return 1;
        const k = revisionAt(config, date, ix, iv, aujourdhui);
        return 'error' in k ? null : k.coefficient;
    });
}
