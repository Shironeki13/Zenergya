import 'server-only';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import {
    analytiqueEffective, codeGenere, codePrestation, codeSite, controleCodeExterne, segment, type AnalytiqueEffective, type AnalytiqueLigne, type CodesAnalytiques, type NiveauAnalytique,
} from '@/lib/analytique';
import { Timestamp } from 'firebase-admin/firestore';
import type { InvoiceLineItem } from '@/lib/types';
import { segmentAffaire } from '@/lib/projects/affaire';
import { STATUTS_ENGAGES } from '@/lib/commandes';

/**
 * Analytique au serveur : codes courts du client, du contrat, de chaque prestation et (en option) de chaque site,
 * code externe par niveau, numérotation des prestations à leur première facture, axes figés du contrat, et pose de
 * l'analytique sur les lignes de facture.
 */

type Doc = FirebaseFirestore.DocumentSnapshot;
const codeDe = async (coll: string, id: unknown): Promise<string | null> => {
    if (!id) return null;
    const d = await adminDb.collection(coll).doc(String(id)).get();
    return d.exists ? (d.get('code') as string | undefined) ?? null : null;
};
const externeDe = (d: Doc) => ({ analyticExternal: d.get('analyticExternal') as string | null | undefined });

/** Site sous une prestation (option du contrat) : code Zenergya « CTN00034-P2-S045 » ou code externe de la prestation du site. */
export type AnalytiqueSite = { serviceId: string; siteId: string; nom: string; analytique: AnalytiqueEffective };
/** Prestation = activité du contrat : un code commun à tous ses sites. */
export type AnalytiquePrestation = { activityId: string; activityCode: string; activityLabel: string; analytique: AnalytiqueEffective; sites: AnalytiqueSite[] };
export type AnalytiqueContrat = {
    clientId: string; contractId: string;
    axes: AnalytiqueLigne['axes'];
    client: AnalytiqueEffective;
    contrat: AnalytiqueEffective;
    prestations: AnalytiquePrestation[];
    /** Analytique par site activée sur le contrat (un code sous chaque prestation). */
    parSite: boolean;
    historique: { code: string; jusquAu: string; motif: string; par: string }[];
};

/** Axes de rattachement : codes de la société (celle du contrat, sinon du client), de l'agence et du secteur du client. */
async function axesClient(client: Doc, companyId?: string | null) {
    const societeId = companyId || client.get('companyId');
    const [societe, agence, secteur] = await Promise.all([codeDe('companies', societeId), codeDe('agencies', client.get('agencyId')), codeDe('sectors', client.get('sectorId'))]);
    return {
        codes: { societe, agence, secteur },
        ids: { companyId: societeId as string | undefined, agencyId: client.get('agencyId') as string | undefined, sectorId: client.get('sectorId') as string | undefined, clientId: client.id },
    };
}

const effClient = (client: Doc) => analytiqueEffective(externeDe(client), codeGenere(client.get('externalCode')), 'numéro du client');

/** Analytique du client seul. */
export async function analytiqueClient(clientId: string): Promise<{ analytique: AnalytiqueEffective }> {
    const client = await adminDb.collection('clients').doc(clientId).get();
    if (!client.exists) throw new Error('Client introuvable.');
    return { analytique: effClient(client) };
}

/** Analytique d'un contrat : client, contrat, une prestation par activité et, si le contrat le demande, ses sites. */
export async function analytiqueContrat(contractId: string): Promise<AnalytiqueContrat> {
    const contract = await adminDb.collection('contracts').doc(contractId).get();
    if (!contract.exists) throw new Error('Contrat introuvable.');
    const client = await adminDb.collection('clients').doc(String(contract.get('clientId'))).get();
    if (!client.exists) throw new Error('Client du contrat introuvable.');
    const [{ codes, ids }, services, activities, sites] = await Promise.all([
        axesClient(client, contract.get('companyId')),
        adminDb.collection('services').where('contractId', '==', contractId).get(), adminDb.collection('activities').get(),
        adminDb.collection('sites').where('contractId', '==', contractId).get(),
    ]);
    const activite = new Map(activities.docs.map(a => [a.id, { code: String(a.get('code') ?? ''), label: String(a.get('label') ?? '') }]));
    const site = new Map(sites.docs.map(d => [d.id, { nom: String(d.get('name') ?? ''), code: d.get('code') as string | undefined }]));
    const numero = contract.get('contractNumber');
    const eContrat = analytiqueEffective(externeDe(contract), codeGenere(numero), 'numéro du contrat');
    const externes = (contract.get('analyticActivites') ?? {}) as Record<string, string>;
    const parSite = contract.get('analyticSite') === true;
    // Activités : celles du contrat et celles de ses prestations actives.
    const actives = services.docs.filter(d => d.get('isActive') !== false);
    const activiteIds = [...new Set([...((contract.get('activityIds') ?? []) as string[]), ...actives.map(d => String(d.get('activityId') ?? ''))])].filter(id => activite.has(id));
    const prestations: AnalytiquePrestation[] = activiteIds.map(id => {
        const a = activite.get(id)!;
        const eP = analytiqueEffective({ analyticExternal: externes[id] }, codePrestation(numero, a.code), 'numéro du contrat ou code de l\'activité');
        return {
            activityId: id, activityCode: a.code, activityLabel: a.label, analytique: eP,
            sites: actives.filter(d => d.get('activityId') === id).map(d => {
                const s = site.get(String(d.get('siteId') ?? ''));
                return { serviceId: d.id, siteId: String(d.get('siteId') ?? ''), nom: s?.nom ?? '', analytique: analytiqueEffective(externeDe(d), codeSite(eP.genere, s?.code), 'code du site') };
            }).sort((x, y) => x.nom.localeCompare(y.nom, 'fr')),
        };
    }).sort((x, y) => x.activityCode.localeCompare(y.activityCode));
    // Axes : figés avec la première facture (un changement de secteur ne déplace pas les ventes d'un contrat non réaffecté).
    const calcules: AnalytiqueLigne['axes'] = {
        ...Object.fromEntries(Object.entries({ ...codes, client: client.get('externalCode'), contrat: numero }).filter(([, v]) => v).map(([k, v]) => [k, segment(v)])),
        ...Object.fromEntries(Object.entries(ids).filter(([, v]) => v)), contractId,
    };
    return {
        clientId: client.id, contractId,
        axes: (contract.get('analyticAxes') as AnalytiqueLigne['axes'] | undefined) ?? calcules,
        client: effClient(client), contrat: eContrat, prestations, parSite,
        historique: (contract.get('analyticHistory') as AnalytiqueContrat['historique'] | undefined) ?? [],
    };
}

/** Fige les axes du contrat à sa première facture (les codes viennent des numéros, ils ne changent pas). */
export async function figerAnalytique(contractId: string): Promise<AnalytiqueContrat> {
    const a = await analytiqueContrat(contractId);
    const ref = adminDb.collection('contracts').doc(contractId);
    if (!(await ref.get()).get('analyticAxes')) await ref.update({ analyticAxes: a.axes });
    return a;
}

/** Analytique d'une ligne du contrat : codes du client, du contrat, de la prestation (activité) et, en option, du site. */
export function analytiqueDeLigne(a: AnalytiqueContrat, line: Pick<InvoiceLineItem, 'serviceId' | 'siteId' | 'activityCode'>): AnalytiqueLigne | null {
    const p = (line.serviceId && a.prestations.find(x => x.sites.some(s => s.serviceId === line.serviceId)))
        || (line.activityCode && a.prestations.find(x => x.activityCode === line.activityCode)) || null;
    const s = a.parSite && p ? p.sites.find(x => x.serviceId === line.serviceId) ?? (line.siteId ? p.sites.find(x => x.siteId === line.siteId) : undefined) : undefined;
    const codes: CodesAnalytiques = Object.fromEntries(Object.entries({
        client: a.client.code, contrat: a.contrat.code, prestation: p?.analytique.code, site: s?.analytique.code,
    }).filter(([, v]) => v)) as CodesAnalytiques;
    const fin = s?.analytique.code ? s.analytique : p?.analytique.code ? p.analytique : a.contrat.code ? a.contrat : a.client;
    if (!fin.code) return null;
    const activite = segment(p?.activityCode ?? line.activityCode);
    return {
        code: fin.code, codes, ...(fin.genere && { genere: fin.genere }), ...(fin.externe && { externe: fin.externe }),
        axes: { ...a.axes, ...(activite && { activite }), ...(line.siteId && { siteId: line.siteId }) },
    };
}

/** Pose l'analytique sur les lignes d'un document du contrat (les lignes qui en portent déjà une sont gardées). */
export function avecAnalytique<T extends InvoiceLineItem>(a: AnalytiqueContrat, lines: T[]): T[] {
    return lines.map(l => {
        if (l.analytique) return l;
        const x = analytiqueDeLigne(a, l);
        return x ? { ...l, analytique: x } : l;
    });
}

// --- Travaux : analytique d'une affaire ---

export type AffaireAnalytique = {
    id: string; code: string; clientId: string; companyId: string; agencyId?: string; sectorId?: string; contractId?: string; siteId?: string; mode?: 'P5' | 'P6';
    analyticCode?: string | null; analyticAxes?: AnalytiqueLigne['axes']; analyticExternal?: string | null;
};

/**
 * Analytique d'une affaire de travaux : code de l'affaire (son numéro sans séparateur, ou son code externe), avec le
 * code du client et, si elle dépend d'un contrat, celui du contrat ; axes figés à la création de l'affaire.
 */
export async function analytiqueAffaire(p: AffaireAnalytique): Promise<{ effective: AnalytiqueEffective; axes: AnalytiqueLigne['axes']; codes: CodesAnalytiques }> {
    const client = await adminDb.collection('clients').doc(p.clientId).get();
    if (!client.exists) throw new Error('Client de l\'affaire introuvable.');
    const contrat = p.contractId ? await adminDb.collection('contracts').doc(p.contractId).get() : null;
    const effective = analytiqueEffective({ analyticExternal: p.analyticExternal }, segmentAffaire(p.code) || null, 'numéro de l\'affaire');
    const codes: CodesAnalytiques = Object.fromEntries(Object.entries({
        client: effClient(client).code, contrat: contrat?.exists ? analytiqueEffective(externeDe(contrat), codeGenere(contrat.get('contractNumber')), '').code : null, affaire: effective.code,
    }).filter(([, v]) => v)) as CodesAnalytiques;
    if (p.analyticAxes) return { effective, axes: p.analyticAxes, codes };
    const agencyId = p.agencyId || (client.get('agencyId') as string | undefined), sectorId = p.sectorId || (client.get('sectorId') as string | undefined);
    const [societe, agence, secteur] = await Promise.all([codeDe('companies', p.companyId), codeDe('agencies', agencyId), codeDe('sectors', sectorId)]);
    const axes: AnalytiqueLigne['axes'] = {
        ...Object.fromEntries(Object.entries({ societe, agence, secteur, client: client.get('externalCode'), contratLie: contrat?.get('contractNumber') }).filter(([, v]) => v).map(([k, v]) => [k, segment(v)])),
        affaire: segmentAffaire(p.code), ...(p.mode && { activite: p.mode }),
        ...Object.fromEntries(Object.entries({ companyId: p.companyId, agencyId, sectorId, clientId: p.clientId, contractId: p.contractId, siteId: p.siteId }).filter(([, v]) => v)),
        projectId: p.id,
    };
    return { effective, axes, codes };
}

/** Analytique à poser sur les lignes de facture d'une affaire ; null si elle n'a pas de code. */
export async function analytiqueLigneAffaire(p: AffaireAnalytique): Promise<AnalytiqueLigne | null> {
    const { effective: e, axes, codes } = await analytiqueAffaire(p);
    return e.code ? { code: e.code, codes, ...(e.genere && { genere: e.genere }), ...(e.externe && { externe: e.externe }), axes } : null;
}

/**
 * Enregistre (ou retire, si vide) un code externe : client, contrat, prestation (activité `activityId` du contrat `id`)
 * ou site (prestation du site : `id` est la prestation du site).
 */
export async function setAnalytiqueExterne(niveau: NiveauAnalytique, id: string, valeur: string, by: string, activityId?: string): Promise<void> {
    const erreur = controleCodeExterne(valeur);
    if (erreur) throw new Error(`Code externe : ${erreur}`);
    const coll = niveau === 'client' ? 'clients' : niveau === 'site' ? 'services' : 'contracts';
    const ref = adminDb.collection(coll).doc(id);
    if (!(await ref.get()).exists) throw new Error('Élément introuvable.');
    const trace = { analyticExternalBy: by, analyticExternalAt: new Date().toISOString() };
    if (niveau === 'prestation') {
        if (!activityId || !/^[A-Za-z0-9_-]{1,64}$/.test(activityId)) throw new Error('Activité de la prestation manquante.');
        await ref.update({ [`analyticActivites.${activityId}`]: valeur.trim() || FieldValue.delete(), ...trace });
        return;
    }
    await ref.update({ analyticExternal: valeur.trim() || FieldValue.delete(), ...trace });
}

/** Active ou retire l'analytique par site d'un contrat (les factures déjà émises gardent leurs codes). */
export async function setAnalytiqueParSite(contractId: string, actif: boolean): Promise<void> {
    const ref = adminDb.collection('contracts').doc(contractId);
    if (!(await ref.get()).exists) throw new Error('Contrat introuvable.');
    await ref.update({ analyticSite: actif });
}

/**
 * Réaffectation : les axes du contrat (société, agence, secteur) suivent le référentiel actuel du client (changement
 * d'agence ou de secteur). Les codes ne changent pas ; les anciens axes restent dans l'historique ; les factures déjà
 * émises gardent les leurs.
 */
export async function reaffecterAnalytique(contractId: string, motif: string, by: string): Promise<AnalytiqueContrat> {
    if (!motif.trim()) throw new Error('Motif de la réaffectation obligatoire.');
    const avant = await analytiqueContrat(contractId);
    const ancien = [avant.axes.societe, avant.axes.agence, avant.axes.secteur].filter(Boolean).join('-') || '—';
    await adminDb.collection('contracts').doc(contractId).update({
        analyticAxes: FieldValue.delete(),
        analyticHistory: FieldValue.arrayUnion({ code: ancien, jusquAu: new Date().toISOString(), motif: motif.trim(), par: by }),
    });
    return figerAnalytique(contractId);
}

// --- Suivi des ventes par analytique ---

export type LigneVente = { analytique: AnalytiqueLigne | null; montant: number; site: string; document: string; date: string };
export type SuiviVentes = {
    lignes: LigneVente[];
    /** Libellés des codes d'axe (« LYO » → « Lyon »), pour l'affichage. */
    libelles: Record<'societe' | 'agence' | 'secteur' | 'client' | 'contrat' | 'activite', Record<string, string>>;
    total: number; nonAffecte: number;
    /** Coûts de la période portant un code analytique : lignes des commandes engagées (à leur date) et heures saisies (à leur coût). */
    achats: LigneVente[];
    totalAchats: number;
};

/**
 * Ventes HT d'une période (dates AAAA-MM-JJ incluses), ligne à ligne, avec leur analytique : factures émises (hors
 * proformas) et avoirs (lignes négatives). Avec les coûts de la même période : commandes engagées et heures.
 */
export async function suiviVentes(debut: string, fin: string): Promise<SuiviVentes> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(debut) || !/^\d{4}-\d{2}-\d{2}$/.test(fin) || fin < debut) throw new Error('Période : dates de début et de fin, dans l\'ordre.');
    const du = Timestamp.fromDate(new Date(`${debut}T00:00:00Z`)), au = Timestamp.fromDate(new Date(`${fin}T23:59:59Z`));
    const [invoices, creditNotes, sites, companies, agencies, sectors, clients, contracts, activities, projects, commandes, heures] = await Promise.all([
        adminDb.collection('invoices').where('date', '>=', du).where('date', '<=', au).get(),
        adminDb.collection('creditNotes').where('date', '>=', du).where('date', '<=', au).get(),
        adminDb.collection('sites').select('name').get(), adminDb.collection('companies').select('code', 'name').get(),
        adminDb.collection('agencies').select('code', 'name').get(), adminDb.collection('sectors').select('code', 'name').get(),
        adminDb.collection('clients').select('externalCode', 'name').get(), adminDb.collection('contracts').select('contractNumber', 'label', 'clientName').get(),
        adminDb.collection('activities').select('code', 'label').get(), adminDb.collection('projects').select('code', 'title', 'clientName').get(),
        adminDb.collection('commandes').where('date', '>=', debut).where('date', '<=', fin).get(), adminDb.collection('heures').where('date', '>=', debut).where('date', '<=', fin).get(),
    ]);
    const nomSite = new Map(sites.docs.map(d => [d.id, String(d.get('name') ?? '')]));
    const jour = (v: unknown) => (v instanceof Timestamp ? v.toDate() : new Date(String(v))).toISOString().slice(0, 10);
    const lignes: LigneVente[] = [];
    const ajouter = (items: InvoiceLineItem[] | undefined, document: string, date: string) => {
        for (const l of items ?? []) {
            if (!l.total) continue;
            lignes.push({ analytique: l.analytique ?? null, montant: l.total, site: l.siteId ? nomSite.get(l.siteId) ?? '' : '', document, date });
        }
    };
    for (const d of invoices.docs) {
        if (d.get('status') === 'proforma') continue;
        ajouter(d.get('lineItems'), String(d.get('invoiceNumber') ?? d.id), jour(d.get('date')));
    }
    // Les lignes d'un avoir sont déjà négatives (annulation : lignes de la facture inversées ; régularisation : écart négatif).
    for (const d of creditNotes.docs) ajouter(d.get('lineItems'), String(d.get('creditNoteNumber') ?? d.id), jour(d.get('date')));
    const lib = (docs: FirebaseFirestore.QueryDocumentSnapshot[], code: string, nom: (d: FirebaseFirestore.QueryDocumentSnapshot) => string) =>
        Object.fromEntries(docs.filter(d => d.get(code)).map(d => [segment(d.get(code)), nom(d)]));
    // Coûts : lignes des commandes engagées (validées, passées, reçues, soldées) et heures, avec l'analytique figée à leur saisie.
    const achats: LigneVente[] = [];
    for (const d of commandes.docs) {
        if (!STATUTS_ENGAGES.includes(d.get('status'))) continue;
        for (const l of (d.get('lines') ?? []) as { total?: number; analytique?: AnalytiqueLigne }[]) if (l.total) achats.push({ analytique: l.analytique ?? null, montant: l.total, site: '', document: String(d.get('number') ?? d.id), date: String(d.get('date')) });
    }
    for (const d of heures.docs) if (d.get('cost') && (d.get('statut') ?? 'validee') === 'validee') achats.push({ analytique: (d.get('analytique') as AnalytiqueLigne | undefined) ?? null, montant: Number(d.get('cost')), site: '', document: `Heures — ${d.get('userName') ?? ''}`, date: String(d.get('date')) });
    const total = Math.round(lignes.reduce((t, l) => t + l.montant, 0) * 100) / 100;
    return {
        lignes,
        libelles: {
            societe: lib(companies.docs, 'code', d => String(d.get('name') ?? '')), agence: lib(agencies.docs, 'code', d => String(d.get('name') ?? '')),
            secteur: lib(sectors.docs, 'code', d => String(d.get('name') ?? '')), client: lib(clients.docs, 'externalCode', d => String(d.get('name') ?? '')),
            contrat: {
                ...lib(contracts.docs, 'contractNumber', d => `${d.get('clientName') ?? ''}${d.get('label') ? ` — ${d.get('label')}` : ''}`),
                ...Object.fromEntries(projects.docs.map(d => [segmentAffaire(String(d.get('code') ?? '')), `Travaux — ${d.get('title') ?? ''}`])),
            },
            activite: { ...lib(activities.docs, 'code', d => String(d.get('label') ?? '')), P5: 'Travaux P5', P6: 'Travaux P6' },
        },
        total, nonAffecte: Math.round(lignes.filter(l => !l.analytique).reduce((t, l) => t + l.montant, 0) * 100) / 100,
        achats, totalAchats: Math.round(achats.reduce((t, l) => t + l.montant, 0) * 100) / 100,
    };
}

// --- Reprise de l'existant ---

export type RepriseAnalytique = {
    /** Contrats lus ; contrats dont les axes sont à figer (avec `apply`). */
    contrats: number; codesFiges: number; nonGenerables: { contrat: string; manque: string[] }[];
    documents: number; lignes: number; sansContrat: number;
};

/**
 * Reprise : fige les codes des contrats (client, contrat, prestations) et pose l'analytique sur les lignes des factures
 * et avoirs déjà émis qui n'en ont pas (le code posé est celui d'aujourd'hui : l'historique n'en avait pas). Simulation
 * par défaut ; `apply` écrit. Les montants, numéros et PDF archivés ne sont pas touchés.
 */
export async function repriseAnalytique(apply: boolean): Promise<RepriseAnalytique> {
    const out: RepriseAnalytique = { contrats: 0, codesFiges: 0, nonGenerables: [], documents: 0, lignes: 0, sansContrat: 0 };
    const contracts = await adminDb.collection('contracts').select('contractNumber').get();
    const parContrat = new Map<string, AnalytiqueContrat>();
    for (const c of contracts.docs) {
        const avant = await analytiqueContrat(c.id).catch(() => null);
        if (!avant) continue;
        out.contrats++;
        // Contrats dont les axes ne sont pas encore figés.
        const aFiger = (await adminDb.collection('contracts').doc(c.id).get()).get('analyticAxes') ? 0 : 1;
        out.codesFiges += aFiger;
        if (!avant.contrat.code) out.nonGenerables.push({ contrat: String(c.get('contractNumber') ?? c.id), manque: avant.contrat.manque });
        parContrat.set(c.id, apply ? await figerAnalytique(c.id) : avant);
    }
    for (const coll of ['invoices', 'creditNotes'] as const) {
        const docs = await adminDb.collection(coll).get();
        for (const d of docs.docs) {
            if (d.get('status') === 'proforma') continue;
            const lines = (d.get('lineItems') ?? []) as InvoiceLineItem[];
            if (!lines.some(l => !l.analytique)) continue;
            // Factures de travaux (devis, situations) : analytique de leur affaire, reprise à part (affaires:reprise).
            if (d.get('quoteId') || d.get('projectId')) { out.sansContrat++; continue; }
            const a = parContrat.get(String(d.get('contractId') ?? ''));
            if (!a) { out.sansContrat++; continue; }
            const maj = avecAnalytique(a, lines);
            const n = maj.filter((l, i) => l.analytique && !lines[i].analytique).length;
            if (!n) continue;
            out.documents++;
            out.lignes += n;
            if (apply) await d.ref.update({ lineItems: maj });
        }
    }
    return out;
}

/** Code externe d'une affaire de travaux (vide : retour au code généré). Les factures déjà émises gardent leur code. */
export async function setAnalytiqueExterneAffaire(projectId: string, valeur: string, by: string): Promise<void> {
    const erreur = controleCodeExterne(valeur);
    if (erreur) throw new Error(`Code externe : ${erreur}`);
    const ref = adminDb.collection('projects').doc(projectId);
    if (!(await ref.get()).exists) throw new Error('Affaire introuvable.');
    await ref.update({ analyticExternal: valeur.trim() || FieldValue.delete(), analyticExternalBy: by, analyticExternalAt: new Date().toISOString() });
}
