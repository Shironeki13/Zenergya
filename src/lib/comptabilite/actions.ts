'use server';

import { exigerModule, requireUser } from '@/lib/auth/server';
import { aAcces } from '@/lib/modules';
import type { ProfilExportComptable } from '@/lib/comptabilite/export';
import {
    annulerLot, enregistrerProfil, exporter, fichierDuLot, listerLots, listerProfils, preparerExport, supprimerProfil,
    type FichierExport, type LotExport, type Preparation, type Selection,
} from '@/services/export-comptable-admin';

/**
 * Export comptable : profils (module Paramétrage), export des pièces et lots (Facturation › Export comptable),
 * annulation d'un lot (administrateurs).
 */

type Result<T> = { success: true; data: T } | { success: false; error: string };
const fail = (e: unknown): { success: false; error: string } => ({ success: false, error: e instanceof Error ? e.message : 'Opération impossible.' });
const plain = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

const exporteur = async () => { const u = await requireUser(); exigerModule(u, 'facturation', 'comptabilite'); return u; };
async function parametreur() {
    const u = await requireUser();
    if (!u.isAdmin && !aAcces(u.profile.modules, 'parametrage')) exigerModule(u, 'parametrage');
    return u;
}

/** Profils : lisibles par le paramétrage et par l'export comptable. */
export async function profilsExportAction(): Promise<Result<ProfilExportComptable[]>> {
    try {
        const u = await requireUser();
        if (!u.isAdmin && !aAcces(u.profile.modules, 'parametrage') && !aAcces(u.profile.modules, 'facturation', 'comptabilite')) exigerModule(u, 'facturation', 'comptabilite');
        return { success: true, data: plain(await listerProfils()) };
    } catch (e) { return fail(e); }
}

export async function enregistrerProfilAction(p: Omit<ProfilExportComptable, 'id'> & { id?: string }): Promise<Result<ProfilExportComptable>> {
    try { await parametreur(); return { success: true, data: plain(await enregistrerProfil(p)) }; } catch (e) { return fail(e); }
}

export async function supprimerProfilAction(id: string): Promise<Result<null>> {
    try { await parametreur(); await supprimerProfil(id); return { success: true, data: null }; } catch (e) { return fail(e); }
}

export async function preparerExportAction(sel: Selection): Promise<Result<Preparation>> {
    try { return { success: true, data: plain(await preparerExport(sel, await exporteur())) }; } catch (e) { return fail(e); }
}

export async function exporterAction(sel: Selection): Promise<Result<{ lot: LotExport; fichier: FichierExport }>> {
    try { return { success: true, data: plain(await exporter(sel, await exporteur())) }; } catch (e) { return fail(e); }
}

export async function lotsExportAction(): Promise<Result<Omit<LotExport, 'profil'>[]>> {
    try { return { success: true, data: plain(await listerLots(await exporteur())) }; } catch (e) { return fail(e); }
}

export async function fichierDuLotAction(lotId: string): Promise<Result<FichierExport>> {
    try { return { success: true, data: plain(await fichierDuLot(lotId, await exporteur())) }; } catch (e) { return fail(e); }
}

export async function annulerLotAction(lotId: string, motif: string): Promise<Result<null>> {
    try { await annulerLot(lotId, motif, await exporteur()); return { success: true, data: null }; } catch (e) { return fail(e); }
}
