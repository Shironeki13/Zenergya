/**
 * Droits d'accès par module (logique pure, partagée par le navigateur et le serveur).
 *
 * - Un **module** (Facturation, Clients et contrats…) regroupe des **sous-modules** (Facturation manuelle, Avoirs…),
 *   calqués sur le menu. Chaque sous-module couvre une ou plusieurs adresses de l'application.
 * - Droits d'un utilisateur (`modules`) : l'identifiant d'un module (« facturation ») donne tout le module, y compris
 *   les pages ajoutées plus tard ; « facturation.manuelle » ne donne que ce sous-module.
 * - Anciens droits (avant les sous-modules : contracts, billing, works, purchases, settings) : convertis sans perte
 *   d'accès (voir `normaliserModules`).
 * - Écrans d'administration (utilisateurs, clés d'API, notifications) : administrateurs seulement.
 */

export type SousModule = { id: string; label: string; routes: string[] };
export type Module = { id: string; label: string; sous: SousModule[] };

export const MODULES_ARBRE: Module[] = [
    {
        id: 'pilotage', label: 'Pilotage', sous: [
            { id: 'suivi', label: 'Suivi facturation', routes: ['/billing/suivi'] },
            { id: 'previsionnel', label: 'Prévisionnel', routes: ['/billing/previsionnel'] },
            { id: 'budgets', label: 'Budgets', routes: ['/billing/budgets'] },
            { id: 'derives', label: 'Dérives P1', routes: ['/billing/derives-p1'] },
            { id: 'simulation', label: 'Simulation de révision', routes: ['/billing/simulation-revision'] },
        ],
    },
    {
        id: 'clients', label: 'Clients et contrats', sous: [
            { id: 'clients', label: 'Clients', routes: ['/clients'] },
            { id: 'tiers', label: 'Syndics et payeurs', routes: ['/clients/tiers'] },
            { id: 'contrats', label: 'Contrats', routes: ['/contracts'] },
            { id: 'sites', label: 'Sites', routes: ['/sites'] },
            { id: 'propositions', label: 'Propositions (IA)', routes: ['/contracts/propositions'] },
            { id: 'contratheque', label: 'Contrathèque', routes: ['/contracts/library', '/admin/validations'] },
            { id: 'commerce', label: 'Demandes commerce', routes: ['/contracts/commerce'] },
        ],
    },
    {
        id: 'facturation', label: 'Facturation', sous: [
            { id: 'manuelle', label: 'Facturation manuelle', routes: ['/billing'] },
            { id: 'groupee', label: 'Facturation groupée', routes: ['/billing/batch'] },
            { id: 'factures', label: 'Factures', routes: ['/invoices'] },
            { id: 'avoirs', label: 'Avoirs', routes: ['/credit-notes'] },
            { id: 'encours', label: 'Encours et relances', routes: ['/billing/encours'] },
            { id: 'rfe', label: 'Facturation électronique', routes: ['/billing/rfe'] },
            { id: 'p1', label: 'Régularisation P1', routes: ['/billing/p1'] },
            { id: 'analytique', label: 'Suivi analytique', routes: ['/billing/analytique'] },
            { id: 'comptabilite', label: 'Export comptable', routes: ['/billing/comptabilite'] },
            { id: 'indices', label: 'Indices', routes: ['/billing/indices'] },
        ],
    },
    {
        id: 'compteurs', label: 'Compteurs et énergie', sous: [
            { id: 'compteurs', label: 'Compteurs', routes: ['/meters'] },
            { id: 'alertes', label: 'Alertes compteurs', routes: ['/meters/alertes'] },
        ],
    },
    {
        id: 'travaux', label: 'Travaux', sous: [
            { id: 'accueil', label: 'Accueil travaux', routes: ['/works'] },
            { id: 'devis', label: 'Devis', routes: ['/quotes'] },
            { id: 'affaires', label: 'Affaires', routes: ['/projects'] },
            { id: 'heures', label: 'Heures', routes: ['/timesheets'] },
            { id: 'bibliotheque', label: 'Bibliothèque de prix', routes: ['/library'] },
        ],
    },
    {
        id: 'achats', label: 'Achats', sous: [
            { id: 'commandes', label: 'Commandes', routes: ['/purchases'] },
            { id: 'energie', label: "Contrats d'énergie", routes: ['/purchases/energie'] },
        ],
    },
    {
        id: 'parametrage', label: 'Paramétrage', sous: [
            { id: 'parametrage', label: 'Paramétrage', routes: ['/settings'] },
            { id: 'imports', label: 'Imports', routes: ['/imports'] },
        ],
    },
];

/** Adresses réservées aux administrateurs. */
const ROUTES_ADMIN = ['/users', '/api-keys', '/admin/notifications'];

/** Anciens identifiants (avant les sous-modules) → modules d'aujourd'hui. */
const ANCIENS: Record<string, string[]> = {
    contracts: ['clients'], billing: ['facturation', 'compteurs'], works: ['travaux'], purchases: ['achats'], settings: ['parametrage'],
};
const IDS = new Set(MODULES_ARBRE.flatMap(m => [m.id, ...m.sous.map(s => `${m.id}.${s.id}`)]));

/**
 * Droits d'aujourd'hui : anciens identifiants convertis, inconnus retirés. Une liste entièrement « ancienne » (ou vide)
 * reçoit aussi le Pilotage, qui était alors ouvert à tous.
 */
export function normaliserModules(modules: string[] | null | undefined): string[] {
    const liste = modules ?? [];
    const anciens = liste.length === 0 || liste.every(m => m in ANCIENS);
    const out = new Set<string>(anciens ? ['pilotage'] : []);
    for (const m of liste) for (const x of ANCIENS[m] ?? [m]) if (IDS.has(x)) out.add(x);
    return [...out];
}

/** Tous les droits (administrateur, admin d'amorçage). */
export const TOUS_LES_MODULES = MODULES_ARBRE.map(m => m.id);

const commence = (pathname: string, route: string) => pathname === route || pathname.startsWith(`${route}/`);

/** Sous-module d'une adresse (la route la plus précise l'emporte) ; 'admin' ; null : ouverte à tous (accueil…). */
export function sousModuleDeRoute(pathname: string): { module: string; sous: string } | 'admin' | null {
    if (ROUTES_ADMIN.some(r => commence(pathname, r))) return 'admin';
    let meilleur: { module: string; sous: string; longueur: number } | null = null;
    for (const m of MODULES_ARBRE) for (const s of m.sous) for (const r of s.routes) {
        if (commence(pathname, r) && (!meilleur || r.length > meilleur.longueur)) meilleur = { module: m.id, sous: s.id, longueur: r.length };
    }
    return meilleur && { module: meilleur.module, sous: meilleur.sous };
}

/** L'utilisateur a-t-il accès au module (entier), ou à l'un des sous-modules donnés ? */
export function aAcces(modules: string[] | null | undefined, module: string, ...sous: string[]): boolean {
    const n = normaliserModules(modules);
    if (n.includes(module)) return true;
    return sous.length ? sous.some(s => n.includes(`${module}.${s}`)) : n.some(x => x.startsWith(`${module}.`));
}

/** Accès à une adresse de l'application (menu, pages). */
export function accesRoute(pathname: string, modules: string[] | undefined, isAdmin: boolean): boolean {
    if (isAdmin) return true;
    const r = sousModuleDeRoute(pathname);
    if (r === null) return true;
    if (r === 'admin') return false;
    return aAcces(modules, r.module, r.sous);
}

/** État de la case d'un module : tout le module, une partie de ses sous-modules, ou rien. */
export function etatModule(modules: string[], module: string): 'tout' | 'partiel' | 'rien' {
    const n = normaliserModules(modules);
    if (n.includes(module)) return 'tout';
    return n.some(x => x.startsWith(`${module}.`)) ? 'partiel' : 'rien';
}

/**
 * Coche ou décoche un module entier, ou un sous-module. Décocher un sous-module d'un module entier le remplace par
 * ses autres sous-modules ; cocher le dernier sous-module manquant donne le module entier.
 */
export function basculerModule(modules: string[], module: string, sous: string | null, coche: boolean): string[] {
    const m = MODULES_ARBRE.find(x => x.id === module);
    if (!m) return modules;
    let n = normaliserModules(modules).filter(x => x !== module && !x.startsWith(`${module}.`));
    let detail = normaliserModules(modules).includes(module) ? m.sous.map(s => s.id) : normaliserModules(modules).filter(x => x.startsWith(`${module}.`)).map(x => x.slice(module.length + 1));
    if (sous === null) detail = coche ? m.sous.map(s => s.id) : [];
    else detail = coche ? [...new Set([...detail, sous])] : detail.filter(s => s !== sous);
    if (detail.length === m.sous.length) n = [...n, module];
    else n = [...n, ...detail.map(s => `${module}.${s}`)];
    return n;
}

/** Libellé lisible des droits (« Facturation (tout), Clients et contrats : Contrats, Sites »). */
export function resumeModules(modules: string[]): string {
    return MODULES_ARBRE.map(m => {
        const e = etatModule(modules, m.id);
        if (e === 'rien') return null;
        if (e === 'tout') return m.label;
        const n = normaliserModules(modules);
        return `${m.label} : ${m.sous.filter(s => n.includes(`${m.id}.${s.id}`)).map(s => s.label).join(', ')}`;
    }).filter(Boolean).join(' · ') || 'Aucun module';
}
