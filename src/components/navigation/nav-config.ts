import {
    AlertTriangle, Building, Calculator, CircleDollarSign, Copy, FileSignature, FileText, Gauge, Home, KeyRound, LayoutDashboard,
    Library, ListChecks, MapPin, MessageSquareQuote, MinusCircle, Scale, Send, Settings, ShieldCheck, Store, TrendingUp, Upload, Users,
    Network, ShoppingCart, Clock, BellRing, Contact, HandCoins, Wallet, TrendingDown, Sparkles, type LucideIcon,
} from 'lucide-react';

import { accesRoute } from '@/lib/modules';
/**
 * Navigation de l'application, organisée par métier : une seule source pour le menu, le fil d'Ariane et la recherche
 * globale (pages).
 */

export type NavItem = { href: string; label: string; icon: LucideIcon; admin?: boolean; /** Réservée à la contrathèque. */ contratheque?: boolean; keywords?: string };
/** Couleur d'un thème du menu : pastille de la rubrique, filet de ses entrées, entrée de la page courante. */
export type NavTon = 'rose' | 'blue' | 'emerald' | 'amber' | 'orange' | 'violet' | 'slate';
export type NavGroup = { id: string; label: string; icon: LucideIcon; ton: NavTon; items: NavItem[] };

export const NAV_GROUPS: NavGroup[] = [
    {
        id: 'pilotage', label: 'Pilotage', icon: LayoutDashboard, ton: 'rose', items: [
            { href: '/dashboard', label: 'Tableau de bord', icon: LayoutDashboard, keywords: 'accueil kpi chiffre affaires' },
            { href: '/billing/suivi', label: 'Suivi facturation', icon: ListChecks, keywords: 'retard échéances à facturer blocages adv impayés' },
            { href: '/billing/previsionnel', label: 'Prévisionnel', icon: TrendingUp, keywords: 'prévision chiffre affaires à venir 12 mois agence activité' },
            { href: '/billing/budgets', label: 'Budgets', icon: Wallet, keywords: 'budget atterrissage marge dépenses dérive contrat client agence activité' },
            { href: '/billing/derives-p1', label: 'Dérives P1', icon: TrendingDown, keywords: 'marge p1 énergie dérive site prix achat consommation fournisseur alerte' },
            { href: '/billing/simulation-revision', label: 'Simulation de révision', icon: Calculator, keywords: 'indice hausse baisse coefficient impact chiffre affaires' },
        ],
    },
    {
        id: 'clients', label: 'Clients et contrats', icon: Building, ton: 'blue', items: [
            { href: '/clients', label: 'Clients', icon: Building, keywords: 'prospects fiches' },
            { href: '/clients/tiers', label: 'Syndics et payeurs', icon: Contact, keywords: 'tiers représentant syndic payeur adressage adresse facture annuaire' },
            { href: '/contracts', label: 'Contrats', icon: FileSignature },
            { href: '/sites', label: 'Sites', icon: MapPin },
            { href: '/contracts/propositions', label: 'Propositions (IA)', icon: Sparkles, keywords: 'propositions lecture ia document pdf création client contrat site import' },
            { href: '/contracts/library', label: 'Contrathèque', icon: Library, keywords: 'documents avenants résiliations reconductions' },
            { href: '/contracts/commerce', label: 'Demandes commerce', icon: Store },
            { href: '/admin/validations', label: 'Validation des documents', icon: ShieldCheck, contratheque: true, keywords: 'avenant os reconduction résiliation syndic be base marché attente' },
        ],
    },
    {
        id: 'facturation', label: 'Facturation', icon: CircleDollarSign, ton: 'emerald', items: [
            { href: '/billing', label: 'Facturation manuelle', icon: CircleDollarSign, keywords: 'émettre facture contrat' },
            { href: '/billing/batch', label: 'Facturation groupée', icon: Copy, keywords: 'lot masse' },
            { href: '/invoices', label: 'Factures', icon: FileText },
            { href: '/credit-notes', label: 'Avoirs', icon: MinusCircle },
            { href: '/billing/encours', label: 'Encours et relances', icon: HandCoins, keywords: 'impayés retard paiement payeur syndic encaissement relance relevé' },
            { href: '/billing/rfe', label: 'Facturation électronique', icon: Send, keywords: 'chorus rfe pdp' },
            { href: '/billing/p1', label: 'Régularisation P1', icon: Scale, keywords: 'acomptes réel dû décompte prix annuel régulariser' },
            { href: '/billing/analytique', label: 'Suivi analytique', icon: Network, keywords: 'ventes marge code projet axe société agence secteur' },
            { href: '/billing/comptabilite', label: 'Export comptable', icon: Calculator, keywords: 'comptabilité écritures journal ventes erp sap sage export lot' },
            { href: '/billing/indices', label: 'Indices', icon: TrendingUp, keywords: 'révision prix insee' },
        ],
    },
    {
        id: 'compteurs', label: 'Compteurs et énergie', icon: Gauge, ton: 'amber', items: [
            { href: '/meters', label: 'Compteurs', icon: Gauge, keywords: 'relevés index pdl pce' },
            { href: '/meters/alertes', label: 'Alertes compteurs', icon: AlertTriangle, keywords: 'dérive index baisse relevé manquant' },
        ],
    },
    {
        id: 'travaux', label: 'Travaux', icon: Calculator, ton: 'orange', items: [
            { href: '/works', label: 'Accueil travaux', icon: Home },
            { href: '/quotes', label: 'Devis', icon: MessageSquareQuote },
            { href: '/projects', label: 'Affaires', icon: Calculator, keywords: 'travaux p5 p6 chantier budget marge rentabilité' },
            { href: '/timesheets', label: 'Heures', icon: Clock, keywords: 'main-d\'œuvre technicien pointage temps saisie import' },
            { href: '/library', label: 'Bibliothèque de prix', icon: Library, keywords: 'articles ouvrages' },
        ],
    },
    {
        id: 'achats', label: 'Achats', icon: ShoppingCart, ton: 'violet', items: [
            { href: '/purchases', label: 'Commandes', icon: ShoppingCart, keywords: 'achat fournisseur validation engagé bon de commande' },
            { href: '/purchases/energie', label: "Contrats d'énergie", icon: Gauge, keywords: 'fournisseur gaz électricité pdl pce point de livraison renouvellement prix molécule' },
        ],
    },
    {
        id: 'admin', label: 'Administration', icon: Settings, ton: 'slate', items: [
            { href: '/settings', label: 'Paramétrage', icon: Settings, keywords: 'sociétés agences activités tva échéanciers stations' },
            { href: '/imports', label: 'Imports', icon: Upload, admin: true, keywords: 'excel csv modèles' },
            { href: '/users', label: 'Utilisateurs', icon: Users, admin: true, keywords: 'droits rôles' },
            { href: '/admin/notifications', label: 'Notifications', icon: BellRing, admin: true, keywords: 'mail courriel alerte envoi journal destinataires' },
            { href: '/api-keys', label: 'Accès API', icon: KeyRound, admin: true },
        ],
    },
];

/** Menu de l'utilisateur : selon ses droits (administrateur, contrathèque) et ses modules (`modules` absent : pas de filtre par module). */
export const navGroupsFor = (isAdmin: boolean, isContratheque = false, modules?: string[]): NavGroup[] =>
    NAV_GROUPS.map(g => ({ ...g, items: g.items.filter(i => (!i.admin || isAdmin) && (!i.contratheque || isContratheque) && (!modules || accesRoute(i.href, modules, isAdmin))) })).filter(g => g.items.length > 0);

/** Entrée du menu qui correspond à une page : la plus précise dont l'adresse est un préfixe (fiches et sous-pages comprises). */
export function activeNavItem(pathname: string, groups: NavGroup[] = NAV_GROUPS): { group: NavGroup; item: NavItem } | null {
    let best: { group: NavGroup; item: NavItem } | null = null;
    for (const group of groups) {
        for (const item of group.items) {
            const match = pathname === item.href || pathname.startsWith(`${item.href}/`);
            if (match && (!best || item.href.length > best.item.href.length)) best = { group, item };
        }
    }
    return best;
}
