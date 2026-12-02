'use server';

import { exigerModule, requireUser } from '@/lib/auth/server';
import { gardePerimetre, requireUserDans } from '@/lib/auth/perimetre-server';
import { ajouterCommentaire, definirResponsable, alertesCompteurs, historiqueCommentaires, suiviFacturation, type NouveauCommentaire, type SuiviFacturation } from '@/services/pilotage-admin';
import type { CommentaireSuivi } from '@/lib/pilotage/tcd';
import type { Alerte } from '@/lib/pilotage/alertes-compteurs';
import { previsionnelFacturation, type Previsionnel } from '@/services/previsionnel-admin';
import { simulationRevision, type SimulationRevision } from '@/services/simulation-revision-admin';

type Result<T> = { success: true; data: T } | { success: false; error: string };
const fail = (e: unknown): { success: false; error: string } => ({ success: false, error: e instanceof Error ? e.message : 'Calcul impossible.' });

export async function suiviFacturationAction(horizonJours: number): Promise<Result<SuiviFacturation>> {
    try {
        const u = await requireUser();
        exigerModule(u, 'pilotage', 'suivi');
        const garde = gardePerimetre(u);
        const s = await suiviFacturation(Math.min(Math.max(horizonJours, 7), 366));
        const visibles = await garde.clients();
        if (!visibles) return { success: true, data: s };
        // Périmètre : échéances, contrats en erreur, émis, commentaires et filtres des seuls clients visibles.
        const echeances = s.echeances.filter(e => visibles.has(e.clientId));
        const contratsEnErreur = s.contratsEnErreur.filter(c => !!c.dims.client && visibles.has(c.dims.client));
        const contrats = new Set([...echeances.map(e => e.contractId), ...contratsEnErreur.map(c => c.contractId)]);
        return { success: true, data: {
            ...s, echeances, contratsEnErreur, commentaires: s.commentaires.filter(c => contrats.has(c.contractId)), emis: s.emis.filter(l => !!l.client && visibles.has(l.client)),
            options: { ...s.options, client: s.options.client.filter(o => visibles.has(o.id)), site: s.options.site.filter(o => !!o.parent && visibles.has(o.parent)) },
        } };
    } catch (e) { return fail(e); }
}

export async function alertesCompteursAction(): Promise<Result<{ today: string; alertes: Alerte[]; compteurs: number }>> {
    try {
        const u = await requireUser();
        exigerModule(u, 'compteurs', 'alertes', 'compteurs');
        const sites = await gardePerimetre(u).ids('sites');
        const a = await alertesCompteurs();
        return { success: true, data: sites ? { ...a, alertes: a.alertes.filter(x => sites.has(x.siteId)) } : a };
    } catch (e) { return fail(e); }
}

export async function historiqueCommentairesAction(contractId: string): Promise<Result<CommentaireSuivi[]>> {
    try { await requireUserDans('contrat', contractId); return { success: true, data: await historiqueCommentaires(String(contractId)) }; } catch (e) { return fail(e); }
}

export async function ajouterCommentaireAction(input: NouveauCommentaire): Promise<Result<CommentaireSuivi>> {
    try { const user = await requireUserDans('contrat', input.contractId); return { success: true, data: await ajouterCommentaire(input, user) }; } catch (e) { return fail(e); }
}

export async function definirResponsableAction(contractId: string, userId: string | null): Promise<Result<null>> {
    try { const user = await requireUserDans('contrat', contractId); await definirResponsable(contractId, userId, user.email); return { success: true, data: null }; } catch (e) { return fail(e); }
}

/** Prévisionnel de facturation sur les mois à venir, limité aux clients du périmètre de l'utilisateur. */
export async function previsionnelFacturationAction(nbMois = 12): Promise<Result<Previsionnel>> {
    try {
        const u = await requireUser();
        exigerModule(u, 'pilotage', 'previsionnel');
        const garde = gardePerimetre(u);
        const p = await previsionnelFacturation(nbMois);
        const visibles = await garde.clients();
        if (!visibles) return { success: true, data: p };
        const lignes = p.lignes.filter(l => visibles.has(l.clientId));
        const contratsEnErreur = p.contratsEnErreur.filter(c => visibles.has(c.clientId));
        return { success: true, data: { ...p, lignes, contratsEnErreur, contrats: new Set(lignes.map(l => l.contractId)).size } };
    } catch (e) { return fail(e); }
}

/** Simulation de révision (variation des indices en %), limitée aux clients du périmètre de l'utilisateur. */
export async function simulationRevisionAction(hypotheses: Record<string, number>): Promise<Result<SimulationRevision>> {
    try {
        const u = await requireUser();
        exigerModule(u, 'pilotage', 'simulation');
        const garde = gardePerimetre(u);
        const s = await simulationRevision(hypotheses);
        const visibles = await garde.clients();
        if (!visibles) return { success: true, data: s };
        return { success: true, data: { ...s, lignes: s.lignes.filter(l => visibles.has(l.clientId)), revisions: s.revisions.filter(r => visibles.has(r.clientId)), nonSimulables: s.nonSimulables.filter(n => visibles.has(n.clientId)) } };
    } catch (e) { return fail(e); }
}
