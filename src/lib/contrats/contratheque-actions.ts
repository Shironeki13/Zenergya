'use server';

import { gardePerimetre, requireUserDans } from '@/lib/auth/perimetre-server';
import { ajouterAnnexe, documentsContrat, montantReviseContratheque, retirerAnnexe, type DocumentsContrat } from '@/services/contratheque-admin';
import { exigerModule, requireAdmin, requireUser } from '@/lib/auth/server';
import type { MontantPrestations } from '@/lib/contrats/contratheque';
import type { AnnexeContrat } from '@/lib/types';

/** Contrathèque : consultation des documents d'un contrat (périmètre) ; annexes ajoutées ou retirées par un administrateur. */

type Result<T> = { success: true; data: T } | { success: false; error: string };
const fail = (e: unknown): { success: false; error: string } => ({ success: false, error: e instanceof Error ? e.message : 'Opération impossible.' });
const plain = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

export async function documentsContratAction(contractId: string): Promise<Result<DocumentsContrat>> {
    try { exigerModule(await requireUserDans('contrat', contractId), 'clients', 'contratheque', 'contrats'); return { success: true, data: plain(await documentsContrat(contractId)) }; } catch (e) { return fail(e); }
}

export async function ajouterAnnexeAction(contractId: string, annexe: { nom: string; categorie?: string; url: string; fichier?: string }): Promise<Result<AnnexeContrat>> {
    try {
        const u = await requireAdmin();
        await gardePerimetre(u).exiger('contrat', contractId);
        return { success: true, data: plain(await ajouterAnnexe(contractId, annexe, u.email)) };
    } catch (e) { return fail(e); }
}

export async function retirerAnnexeAction(contractId: string, annexeId: string): Promise<Result<null>> {
    try {
        const u = await requireAdmin();
        await gardePerimetre(u).exiger('contrat', contractId);
        await retirerAnnexe(contractId, annexeId);
        return { success: true, data: null };
    } catch (e) { return fail(e); }
}

/** Montant annuel HT des prestations en vigueur, au prix révisé du jour, sur le périmètre de l'utilisateur. */
export async function montantReviseAction(): Promise<Result<MontantPrestations>> {
    try {
        const u = await requireUser();
        exigerModule(u, 'clients', 'contratheque');
        const clients = await gardePerimetre(u).clients();
        const aujourdhui = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' });
        return { success: true, data: plain(await montantReviseContratheque(clients ?? null, aujourdhui)) };
    } catch (e) { return fail(e); }
}
