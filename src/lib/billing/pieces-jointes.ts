/**
 * Pièces jointes aux factures (logique pure, partagée par le navigateur et le serveur).
 *
 * Les pièces sont déposées **avant** l'émission, car le PDF d'une facture émise n'est plus jamais réécrit :
 * - le **bon de commande** d'un engagement juridique du contrat (fiche contrat › Chorus Pro), joint à toute facture
 *   datée dans la période de l'engagement ;
 * - les **annexes du contrat** : jointes à toutes les factures, à celles dont la période recoupe une période donnée,
 *   ou à la prochaine facture seulement (pièce ponctuelle) ; éventuellement réservées à un site (« une facture par site »).
 *
 * À l'émission, les pièces retenues sont copiées à côté du PDF archivé et figées sur la facture (empreinte SHA-256).
 * Transmission : facture et pièces séparées (par défaut), ou un PDF unique fusionné, selon le contrat.
 * Taille : 4 Mo par pièce visés pour les flux (Chorus Pro accepte 10 Mo au plus), 10 Mo refusés au dépôt.
 */
import type { ChorusLegalCommitment } from '@/lib/types';
import { legalCommitmentAt } from '@/lib/einvoicing';

export const TAILLE_CIBLE = 4 * 1024 * 1024;
export const TAILLE_MAX = 10 * 1024 * 1024;

/** Fichier PDF déposé (images converties en PDF au dépôt). */
export type PieceJointe = {
    id: string;
    nom: string;
    path: string;
    taille: number;
    sha256: string;
    pages?: number;
    deposeLe: string;
    deposePar: string;
};

export type ModeAnnexe = 'toujours' | 'periode' | 'prochaine';
export type AnnexeFacture = PieceJointe & {
    mode: ModeAnnexe;
    /** Mode « période » : jours inclus (AAAA-MM-JJ). */
    du?: string;
    au?: string;
    /** Réservée aux factures de ce site (« une facture par site »). */
    siteId?: string;
    /** Pièce ponctuelle : facture qui l'a emportée. */
    utiliseePar?: { factureId: string; numero: string; le: string };
};

export type OriginePiece = 'generee' | 'engagement' | 'contrat' | 'ponctuelle';
/** Pièce figée sur une facture émise. */
export type PieceFigee = { nom: string; path: string; taille: number; sha256: string; origine: OriginePiece; source: string; pages?: number };

export type ModePiecesJointes = 'separees' | 'fusionnees';

export const LIBELLE_ORIGINE: Record<OriginePiece, string> = { generee: 'Annexe générée', engagement: 'Bon de commande', contrat: 'Annexe du contrat', ponctuelle: 'Pièce de cette facture' };
export const LIBELLE_MODE: Record<ModeAnnexe, string> = { toujours: 'Toutes les factures', periode: 'Factures de la période', prochaine: 'Prochaine facture seulement' };

/** Engagement juridique en vigueur à une date : même règle que l'adressage Chorus (lib/einvoicing). */
export const engagementA = legalCommitmentAt;

/** `siteId` : facture d'un site ; `siteIds` : sites des lignes d'une facture multi-site (un bon de commande par engagement). */
export type FactureCible = { date: string; debut?: string; fin?: string; siteId?: string; siteIds?: string[] };
export type PieceRetenue = { piece: PieceJointe; origine: OriginePiece; source: string };

/** Pièces à joindre à une facture : bon de commande de l'engagement en vigueur, puis annexes du contrat. */
export function piecesPourFacture(contrat: { chorus?: { legalCommitments?: (ChorusLegalCommitment & { piece?: PieceJointe })[] }; annexesFacture?: AnnexeFacture[] }, f: FactureCible): PieceRetenue[] {
    const jour = f.date.slice(0, 10);
    const debut = (f.debut ?? jour).slice(0, 10), fin = (f.fin ?? jour).slice(0, 10);
    const out: PieceRetenue[] = [];
    const sites: (string | undefined)[] = f.siteId ? [f.siteId] : f.siteIds?.length ? f.siteIds : [undefined];
    const vus = new Set<string>();
    for (const s of sites) {
        const ej = engagementA(contrat.chorus?.legalCommitments, jour, s) as (ChorusLegalCommitment & { piece?: PieceJointe }) | undefined;
        if (ej?.piece && !vus.has(ej.piece.path)) { vus.add(ej.piece.path); out.push({ piece: ej.piece, origine: 'engagement', source: ej.number }); }
    }
    for (const a of contrat.annexesFacture ?? []) {
        if (a.siteId && f.siteId && a.siteId !== f.siteId) continue;
        if (a.siteId && !f.siteId) continue;
        if (a.mode === 'prochaine' && a.utiliseePar) continue;
        if (a.mode === 'periode' && ((a.du && fin < a.du) || (a.au && debut > a.au))) continue;
        out.push({ piece: a, origine: a.mode === 'prochaine' ? 'ponctuelle' : 'contrat', source: a.id });
    }
    return out;
}

export const mo = (octets: number) => `${(octets / 1024 / 1024).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo`;

/** Alertes de taille : pièce au-delà de 4 Mo ; en mode fusionné, PDF unique au-delà de 4 Mo ou de 10 Mo. */
export function alertesTaille(pieces: { nom: string; taille: number }[], mode: ModePiecesJointes, tailleFacture = 0): string[] {
    const a: string[] = [];
    for (const p of pieces) if (p.taille > TAILLE_CIBLE) a.push(`« ${p.nom} » pèse ${mo(p.taille)} : au-delà des 4 Mo visés pour les flux.`);
    if (mode === 'fusionnees' && pieces.length) {
        const total = tailleFacture + pieces.reduce((s, p) => s + p.taille, 0);
        if (total > TAILLE_MAX) a.push(`PDF fusionné d'environ ${mo(total)} : au-delà des 10 Mo acceptés par Chorus Pro ; joindre les pièces séparément.`);
        else if (total > TAILLE_CIBLE) a.push(`PDF fusionné d'environ ${mo(total)} : au-delà des 4 Mo visés.`);
    }
    return a;
}

/** Nom de fichier sûr pour le stockage. */
export const nomSur = (nom: string) => nom.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/_+/g, '_').slice(-100) || 'piece';
