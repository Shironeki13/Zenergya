export interface IndexFetchResult {
    period: string; // YYYY-MM
    value: number;
    source: string;
    /** Date (AAAA-MM-JJ) à laquelle la source a publié ou mis à jour cette valeur, si elle la donne. */
    publishedAt?: string;
    /** Date et heure exactes de publication (ISO), quand la source les donne (flux RSS de l'INSEE). */
    publieLe?: string;
    /** D'où vient `publishedAt` : flux RSS de l'INSEE, ou date de mise à jour de la série. */
    origineDate?: 'rss' | 'source';
    /** Date de parution au Journal officiel de cette valeur (INSEE, `DATE_JO`), valeur par valeur. */
    dateJO?: string;
    /** Valeur provisoire (susceptible d'être révisée par la source). */
    provisoire?: boolean;
}

export interface IndexFetcher {
    code: string;
    fetch: () => Promise<IndexFetchResult[]>;
    /** Indice statistique (INSEE, par défaut) ou prix de marché (PEG, CEE) : règle le contrôle des variations. */
    famille?: 'statistique' | 'marche';
    /** Série arrêtée (ancienne base) : gardée pour l'historique, sans alerte de retard. */
    arretee?: boolean;
}
