import { toDay } from '@/lib/services/site-amounts';

/**
 * Contrathèque (logique pure) : arborescence société › agence › secteur › clients, état des contrats (pastilles) et
 * documents d'un contrat classés par typologie.
 */

export type EtatContrat = 'actif' | 'validation' | 'termine' | 'resilie';
export const LIBELLE_ETAT: Record<EtatContrat, string> = { actif: 'Actif', validation: 'En validation', termine: 'Terminé', resilie: 'Résilié' };

type ContratMin = { id: string; clientId: string; status?: string; validationStatus?: string; endDate?: unknown };
/** Jour (Paris) d'une date stockée : AAAA-MM-JJ, ISO avec heure, Timestamp ou { seconds }. */
export const jour = (d: unknown): string | null =>
    d && typeof d === 'object' && typeof (d as { seconds?: unknown }).seconds === 'number' && typeof (d as { toDate?: unknown }).toDate !== 'function'
        ? toDay(new Date((d as { seconds: number }).seconds * 1000)) : toDay(d);

/** État affiché d'un contrat : résilié, terminé (statut ou date de fin passée), en validation (brouillon, attente, refus), actif. */
export function etatContrat(c: ContratMin, aujourdhui: string): EtatContrat {
    if (c.status === 'Résilié') return 'resilie';
    if (c.status === 'Terminé') return 'termine';
    if (c.status === 'Brouillon' || (c.validationStatus && c.validationStatus !== 'validated')) return 'validation';
    const fin = jour(c.endDate);
    return fin && fin < aujourdhui ? 'termine' : 'actif';
}

export type NoeudClient = { id: string; nom: string; etats: Record<EtatContrat, number> };
export type NoeudSecteur = { id: string; nom: string; clients: NoeudClient[] };
export type NoeudAgence = { id: string; nom: string; secteurs: NoeudSecteur[] };
export type NoeudSociete = { id: string; nom: string; agences: NoeudAgence[] };

const SANS = '__sans__';
const vide = (): Record<EtatContrat, number> => ({ actif: 0, validation: 0, termine: 0, resilie: 0 });
const tri = <T extends { nom: string; id: string }>(l: T[]) => l.sort((a, b) => (a.id === SANS ? 1 : b.id === SANS ? -1 : a.nom.localeCompare(b.nom, 'fr')));

/**
 * Arborescence des clients par société, agence et secteur (rattachement du client), avec le nombre de contrats par
 * état. Un client sans rattachement va dans « Sans société / agence / secteur ». `filtre` : texte cherché dans le nom
 * du client, de son secteur, agence ou société (les branches vides sont retirées).
 */
export function arborescence(
    ref: { companies: { id: string; name: string; code?: string }[]; agencies: { id: string; name: string }[]; sectors: { id: string; name: string }[] },
    clients: { id: string; name: string; companyId?: string; agencyId?: string; sectorId?: string }[],
    contrats: ContratMin[], aujourdhui: string, filtre = '',
): NoeudSociete[] {
    const norm = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const mots = norm(filtre).split(/\s+/).filter(Boolean);
    const nom = (l: { id: string; name: string }[], id: string | undefined, defaut: string) => l.find(x => x.id === id)?.name ?? defaut;
    const etats = new Map<string, Record<EtatContrat, number>>();
    for (const c of contrats) { const e = etats.get(c.clientId) ?? vide(); e[etatContrat(c, aujourdhui)]++; etats.set(c.clientId, e); }
    const societes = new Map<string, NoeudSociete>();
    for (const cl of clients) {
        const soc = ref.companies.some(x => x.id === cl.companyId) ? cl.companyId! : SANS;
        const ag = ref.agencies.some(x => x.id === cl.agencyId) ? cl.agencyId! : SANS;
        const se = ref.sectors.some(x => x.id === cl.sectorId) ? cl.sectorId! : SANS;
        const noms = [nom(ref.companies, soc, 'Sans société'), nom(ref.agencies, ag, 'Sans agence'), nom(ref.sectors, se, 'Sans secteur'), cl.name];
        if (mots.length && !mots.every(m => norm(noms.join(' ')).includes(m))) continue;
        const s = societes.get(soc) ?? { id: soc, nom: noms[0], agences: [] };
        societes.set(soc, s);
        let a = s.agences.find(x => x.id === ag);
        if (!a) s.agences.push(a = { id: ag, nom: noms[1], secteurs: [] });
        let sec = a.secteurs.find(x => x.id === se);
        if (!sec) a.secteurs.push(sec = { id: se, nom: noms[2], clients: [] });
        sec.clients.push({ id: cl.id, nom: cl.name, etats: etats.get(cl.id) ?? vide() });
    }
    const out = tri([...societes.values()]);
    for (const s of out) { tri(s.agences); for (const a of s.agences) { tri(a.secteurs); for (const se of a.secteurs) se.clients.sort((x, y) => x.nom.localeCompare(y.nom, 'fr')); } }
    return out;
}

// --- Documents d'un contrat, par typologie ---

export type Categorie = 'base' | 'avenant' | 'os' | 'reconduction' | 'resiliation' | 'syndic' | 'be' | 'annexe';
export const CATEGORIES: { id: Categorie; libelle: string; description: string }[] = [
    { id: 'base', libelle: 'Base marché', description: 'Pièces du marché : contrat, CCAP, CCTP, DPGF, acte d\'engagement, notification…' },
    { id: 'avenant', libelle: 'Avenants', description: 'Modifications du contrat (durée, périmètre, montants).' },
    { id: 'os', libelle: 'Ordres de service', description: 'Travaux ou prestations commandés hors forfait.' },
    { id: 'reconduction', libelle: 'Reconductions', description: 'Prolongations du contrat.' },
    { id: 'resiliation', libelle: 'Résiliations', description: 'Fin anticipée du contrat.' },
    { id: 'syndic', libelle: 'Changements de syndic', description: 'Nouveau représentant du client (adresse de facturation).' },
    { id: 'be', libelle: 'Changements de BE', description: 'Bureau d\'études désigné.' },
    { id: 'annexe', libelle: 'Annexes', description: 'Documents complémentaires ajoutés par un administrateur (plans, inventaires, rapports, courriers…).' },
];

export type EtatDocument = 'valide' | 'attente' | 'refuse' | null;
export type DocContratheque = { id: string; categorie: Categorie; titre: string; date: string | null; resume: string; etat: EtatDocument; url: string | null; fichier: string | null; annexeId?: string };

type Evenement = { id: string; validationStatus?: string; effectiveDate?: string; createdAt?: string; documentUrl?: string; documentName?: string; description?: string };
const etatDe = (v?: string): EtatDocument => (v === 'validated' ? 'valide' : v === 'pending_validation' ? 'attente' : v === 'refused' ? 'refuse' : null);
const fr = (d?: string | null) => (d ? d.slice(0, 10).split('-').reverse().join('/') : '');

/** Documents d'un contrat classés par typologie, les plus récents d'abord dans chaque typologie. */
export function classerDocuments(
    contrat: { documents?: { name: string; type?: string; url: string }[]; annexes?: { id: string; nom: string; categorie?: string; url: string; fichier?: string; ajouteLe: string; ajoutePar: string }[]; validationStatus?: string },
    ev: {
        amendments?: (Evenement & { nature?: string; newEndDate?: string; impactP1?: number; impactP2?: number; impactP3?: number })[];
        renewals?: (Evenement & { duration?: string; newEndDate?: string })[];
        terminations?: (Evenement & { reason?: string })[];
        trusteeChanges?: (Evenement & { newRepresentative?: string; currentRepresentative?: string })[];
        beChanges?: (Evenement & { newBe?: string; currentBe?: string })[];
    },
): Record<Categorie, DocContratheque[]> {
    const out = Object.fromEntries(CATEGORIES.map(c => [c.id, [] as DocContratheque[]])) as Record<Categorie, DocContratheque[]>;
    const date = (e: Evenement) => (e.effectiveDate || e.createdAt || '').slice(0, 10) || null;
    const ajoute = (categorie: Categorie, e: Evenement, titre: string, resume: string) => out[categorie].push({
        id: `${categorie}:${e.id}`, categorie, titre, date: date(e), resume, etat: etatDe(e.validationStatus), url: e.documentUrl ?? null, fichier: e.documentName ?? null,
    });
    (contrat.documents ?? []).forEach((d, i) => out.base.push({ id: `base:${i}`, categorie: 'base', titre: d.type && d.type !== d.name ? `${d.type} — ${d.name}` : d.name, date: null, resume: '', etat: etatDe(contrat.validationStatus), url: d.url, fichier: d.name }));
    for (const a of ev.amendments ?? []) {
        const impacts = ([['P1', a.impactP1], ['P2', a.impactP2], ['P3', a.impactP3]] as const).filter(([, v]) => v).map(([k, v]) => `${k} ${v! > 0 ? '+' : ''}${v} € HT/an`);
        ajoute(a.nature === 'os' ? 'os' : 'avenant', a, a.nature === 'os' ? 'Ordre de service' : 'Avenant', [a.description, a.newEndDate && `nouvelle fin le ${fr(a.newEndDate)}`, ...impacts].filter(Boolean).join(' · '));
    }
    for (const r of ev.renewals ?? []) ajoute('reconduction', r, 'Reconduction', [r.duration && `pour ${r.duration}`, r.newEndDate && `jusqu'au ${fr(r.newEndDate)}`].filter(Boolean).join(' · '));
    for (const t of ev.terminations ?? []) ajoute('resiliation', t, 'Résiliation', [t.reason, t.effectiveDate && `effet le ${fr(t.effectiveDate)}`].filter(Boolean).join(' · '));
    for (const t of ev.trusteeChanges ?? []) ajoute('syndic', t, 'Changement de syndic', [t.currentRepresentative && `${t.currentRepresentative} →`, t.newRepresentative].filter(Boolean).join(' '));
    for (const b of ev.beChanges ?? []) ajoute('be', b, 'Changement de bureau d\'études', [b.currentBe && `${b.currentBe} →`, b.newBe].filter(Boolean).join(' '));
    for (const x of contrat.annexes ?? []) out.annexe.push({ id: `annexe:${x.id}`, categorie: 'annexe', titre: x.nom, date: x.ajouteLe.slice(0, 10), resume: [x.categorie, `ajoutée par ${x.ajoutePar}`].filter(Boolean).join(' · '), etat: null, url: x.url, fichier: x.fichier ?? null, annexeId: x.id });
    for (const c of CATEGORIES) if (c.id !== 'base') out[c.id].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
    return out;
}

// --- Indicateurs de la contrathèque ---

export type Indicateurs = {
    actifs: number; enValidation: number; termines: number; resilies: number;
    /** Montant annuel HT des prestations en vigueur des contrats actifs (révisé si un coefficient est fourni), total et par activité. */
    montant: MontantPrestations;
    /** Contrats actifs qui arrivent à échéance dans les 6 mois (les plus proches d'abord). */
    echeances: { id: string; clientId: string; numero: string; libelle: string; client: string; fin: string }[];
    /** Contrats actifs par agence du client (plus nombreux d'abord). */
    parAgence: { id: string; nom: string; actifs: number }[];
};

export type MontantPrestations = {
    total: number; parActivite: { code: string; montant: number }[];
    /** P1 au compteur, au DJU ou en acomptes : sans montant fixe. */
    variables: number;
    /** Prestations révisables dont la révision du jour n'a pas pu être calculée (indice manquant…) : comptées au prix de base. */
    nonRevisees: number;
    revise: boolean;
};

type ServiceMin = { contractId: string; activityId?: string; price?: number | string | null; isActive?: boolean; startDate?: unknown; endDate?: unknown; p1Mode?: string };
const ajouterMois = (jourIso: string, n: number) => { const d = new Date(`${jourIso}T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); };

/**
 * Indicateurs : contrats par état, montant annuel HT des prestations en vigueur aujourd'hui (contrats actifs, par
 * activité ; P1 au compteur, au DJU ou en acomptes sans montant fixe : comptées à part), échéances sous 6 mois, contrats
 * actifs par agence.
 */
export function montantPrestations<S extends ServiceMin, C extends ContratMin>(
    contrats: C[], services: S[], activities: { id: string; code: string }[], aujourdhui: string,
    /** Coefficient de révision du jour d'une prestation : 1 sans révision, null si impossible à calculer. Absent : prix de base. */
    coefficient?: (s: S, c: C) => number | null,
): MontantPrestations {
    const contrat = new Map(contrats.map(c => [c.id, c]));
    const parAct = new Map<string, number>();
    let variables = 0, nonRevisees = 0;
    for (const s of services) {
        const c = contrat.get(s.contractId);
        if (!c || etatContrat(c, aujourdhui) !== 'actif' || s.isActive === false) continue;
        const debut = jour(s.startDate), fin = jour(s.endDate);
        if ((debut && debut > aujourdhui) || (fin && fin < aujourdhui)) continue;
        if (s.p1Mode && s.p1Mode !== 'forfait') { variables++; continue; }
        const k = coefficient ? coefficient(s, c) : 1;
        if (k === null) nonRevisees++;
        const code = activities.find(a => a.id === s.activityId)?.code ?? '—';
        parAct.set(code, Math.round(((parAct.get(code) ?? 0) + (Number(s.price) || 0) * (k ?? 1)) * 100) / 100);
    }
    const parActivite = [...parAct].map(([code, montant]) => ({ code, montant })).sort((a, b) => b.montant - a.montant);
    return { total: Math.round(parActivite.reduce((t, x) => t + x.montant, 0) * 100) / 100, parActivite, variables, nonRevisees, revise: !!coefficient };
}

export function indicateursContratheque(
    contrats: (ContratMin & { contractNumber?: string; label?: string; name?: string; clientName?: string })[],
    services: ServiceMin[], activities: { id: string; code: string }[],
    clients: { id: string; agencyId?: string }[], agencies: { id: string; name: string }[], aujourdhui: string,
): Indicateurs {
    const etat = new Map(contrats.map(c => [c.id, etatContrat(c, aujourdhui)]));
    const compte = (e: EtatContrat) => [...etat.values()].filter(x => x === e).length;
    const limite = ajouterMois(aujourdhui, 6);
    const echeances = contrats.filter(c => etat.get(c.id) === 'actif').map(c => ({ c, fin: jour(c.endDate) }))
        .filter((x): x is { c: typeof x.c; fin: string } => !!x.fin && x.fin >= aujourdhui && x.fin <= limite)
        .sort((a, b) => a.fin.localeCompare(b.fin))
        .map(({ c, fin }) => ({ id: c.id, clientId: c.clientId, numero: c.contractNumber ?? '', libelle: c.label || c.name || '', client: c.clientName ?? '', fin }));
    const agenceDe = new Map(clients.map(c => [c.id, c.agencyId]));
    const agences = new Map<string, number>();
    for (const c of contrats) if (etat.get(c.id) === 'actif') { const a = agenceDe.get(c.clientId) ?? ''; agences.set(a, (agences.get(a) ?? 0) + 1); }
    return {
        actifs: compte('actif'), enValidation: compte('validation'), termines: compte('termine'), resilies: compte('resilie'),
        montant: montantPrestations(contrats, services, activities, aujourdhui),
        echeances,
        parAgence: [...agences].map(([id, actifs]) => ({ id, nom: agencies.find(a => a.id === id)?.name ?? 'Sans agence', actifs })).sort((a, b) => b.actifs - a.actifs || a.nom.localeCompare(b.nom, 'fr')),
    };
}
