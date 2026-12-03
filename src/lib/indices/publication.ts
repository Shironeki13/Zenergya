/**
 * Date de publication des valeurs d'indices. Les sources ne la donnent pas toujours valeur par valeur :
 * - INSEE, dernière valeur : la date (et l'heure) de publication du jeu de données dans le flux RSS de l'INSEE
 *   (`<pubDate>`), si elle tombe le jour de la mise à jour de la série ; sinon cette date de mise à jour (`LAST_UPDATE`) ;
 * - INSEE, valeurs antérieures (hors de la fenêtre de 30 jours du flux) : la date de parution au Journal officiel (`DATE_JO`) ;
 * - les autres (CEE, PEG) : aucune ; on retient le jour où la synchronisation voit la valeur pour la première fois
 *   (exact à un jour près si la synchronisation passe chaque jour).
 * Une valeur ancienne découverte en même temps qu'une plus récente (première reprise d'historique) n'a pas de date
 * de publication connue. Module sans dépendance serveur.
 */

export type OrigineDate = 'rss' | 'source' | 'jo' | 'detection';
export type Publication = { publicationDate: string; origine: OrigineDate; publieLe?: string } | null;

const jour = (s?: string | null) => (s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null);

/**
 * Date de publication d'une valeur nouvelle : seule la plus récente période reçue a une date (celle de la source si elle
 * est connue et pas dans le futur, sinon le jour même) ; les périodes plus anciennes : inconnue.
 */
export function datePublication(
    period: string, plusRecente: string, publiee: string | null | undefined, aujourdhui: string,
    extra: { origine?: 'rss' | 'source'; publieLe?: string; dateJO?: string } = {},
): Publication {
    const jo = jour(extra.dateJO);
    if (period !== plusRecente) return jo && jo <= aujourdhui ? { publicationDate: jo, origine: 'jo' } : null;
    const p = jour(publiee);
    if (p && p <= aujourdhui) return { publicationDate: p, origine: extra.origine ?? 'source', ...(extra.origine === 'rss' && extra.publieLe && { publieLe: extra.publieLe }) };
    return { publicationDate: aujourdhui, origine: 'detection' };
}

/** Statut INSEE d'une observation : « DEF » définitive ; autre (« P », « SD »…) : provisoire, susceptible d'être révisée. */
export const estProvisoire = (qualite?: string | null) => !!qualite && qualite.toUpperCase() !== 'DEF';

export const LIBELLE_ORIGINE: Record<OrigineDate, string> = {
    rss: 'date de publication du flux RSS de l\'INSEE',
    source: 'date de mise à jour donnée par la source',
    jo: 'date de parution au Journal officiel',
    detection: 'jour où la synchronisation a vu la valeur pour la première fois',
};
