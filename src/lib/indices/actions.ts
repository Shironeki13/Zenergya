'use server';

import { requireModule, requireUser } from '@/lib/auth/server';
import { ficheSerieInsee, type FicheSerieInsee } from '@/services/indices-sources-admin';
import { dernieresSyncs, type RapportSync } from '@/services/index-sync';

/** Journal de la synchronisation automatique des indices (derniers passages), pour l'écran des indices. */
export async function dernieresSyncsAction(n = 5): Promise<{ success: true; data: RapportSync[] } | { success: false; error: string }> {
    try {
        await requireUser();
        return { success: true, data: JSON.parse(JSON.stringify(await dernieresSyncs(Math.min(Math.max(n, 1), 30)))) };
    } catch (e) {
        return { success: false, error: e instanceof Error ? e.message : 'Journal indisponible.' };
    }
}

/** Fiche d'une série INSEE (titre, famille, série arrêtée et série qui prend la suite, dernière valeur) : bouton « Tester ». */
export async function ficheSerieInseeAction(idbank: string): Promise<{ success: true; data: FicheSerieInsee } | { success: false; error: string }> {
    try {
        await requireModule('facturation', 'indices');
        return { success: true, data: await ficheSerieInsee(String(idbank ?? '')) };
    } catch (e) {
        return { success: false, error: e instanceof Error ? e.message : 'Série INSEE illisible.' };
    }
}
