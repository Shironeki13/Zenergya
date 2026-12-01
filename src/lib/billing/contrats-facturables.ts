/**
 * Contrats à parcourir pour facturer, suivre et prévoir (logique pure, sans dépendance serveur).
 *
 * Un contrat « Actif » est toujours parcouru. Un contrat « Résilié » l'est aussi tant que sa résiliation n'a pas pris
 * effet (la validation pose le statut dès qu'elle est acceptée, même pour une date d'effet future), puis pendant
 * `RELIQUAT_JOURS` jours après, le temps de facturer le reliquat (échéances à terme échu, retard de facturation).
 * Au-delà, il n'est plus parcouru : un reliquat plus ancien se facture depuis la facturation manuelle du contrat.
 */
import { finFacturation } from './contract-billing';

/** Statuts des contrats lus pour la facturation, le suivi et le prévisionnel (requête Firestore `in`). */
export const STATUTS_PARCOURUS = ['Actif', 'Résilié'] as const;

/** Jours pendant lesquels un contrat résilié reste parcouru après la date d'effet de sa résiliation. */
export const RELIQUAT_JOURS = 365;

/** Champs lus sur le document du contrat (données Firestore brutes : dates en texte ou Timestamp). */
type ContratStatut = { status?: unknown; endDate?: unknown; terminationDate?: unknown };

const decaler = (jour: string, jours: number) => new Date(Date.parse(`${jour}T00:00:00Z`) + jours * 86_400_000).toISOString().slice(0, 10);

/**
 * Le contrat doit-il être parcouru au jour `aujourdhui` (AAAA-MM-JJ) ?
 * @param reliquat inclure les contrats résiliés dont la résiliation a pris effet depuis moins de `RELIQUAT_JOURS` jours
 *   (facturation groupée, suivi) ; sans reliquat, seulement ceux qui ont encore des jours à facturer (prévisionnel).
 */
export function contratParcouru(contrat: ContratStatut, aujourdhui: string, reliquat: boolean): boolean {
    if (contrat.status === 'Actif') return true;
    if (contrat.status !== 'Résilié') return false;
    const fin = finFacturation(contrat);
    if (!fin) return false;
    return fin >= (reliquat ? decaler(aujourdhui, -RELIQUAT_JOURS) : aujourdhui);
}
