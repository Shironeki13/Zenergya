import { randomUUID } from 'crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { classerDocuments, type Categorie, type DocContratheque } from '@/lib/contrats/contratheque';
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
