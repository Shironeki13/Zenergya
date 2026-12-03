import * as cheerio from 'cheerio';

/**
 * Flux RSS des mises à jour de la banque de données macroéconomiques de l'INSEE (`bdm.insee.fr/series/sdmx/rss/donnees`) :
 * les jeux de données (« dataflows ») mis à jour au cours des 30 derniers jours, avec leur date de publication
 * (`<pubDate>`, à la minute, en GMT). Le titre de chaque entrée commence par l'identifiant du jeu : « [INDEX-BT-TP-DIV-IM-2010] … ».
 * Une série se rattache à son jeu de données dans le registre (`createInseeFetcher(…, { dataflow })`).
 */
export const URL_RSS_INSEE = 'https://bdm.insee.fr/series/sdmx/rss/donnees';

/** Dernière publication de chaque jeu de données du flux : identifiant → date ISO (UTC). */
export function lireRssInsee(xml: string): Map<string, string> {
    const $ = cheerio.load(xml, { xmlMode: true });
    const out = new Map<string, string>();
    $('item').each((_, el) => {
        const titre = $(el).find('title').first().text();
        const id = /^\s*\[([^\]]+)\]/.exec(titre)?.[1]?.trim();
        const d = new Date($(el).find('pubDate').first().text().trim());
        if (!id || Number.isNaN(d.getTime())) return;
        const iso = d.toISOString();
        if (!out.has(id) || out.get(id)! < iso) out.set(id, iso);
    });
    return out;
}

/** Jour de Paris (AAAA-MM-JJ) d'une date ISO : une publication à 23 h 30 GMT tombe le lendemain à Paris. */
export const jourParisDe = (iso: string) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });

let cache: { le: number; dates: Promise<Map<string, string>> } | null = null;

/** Flux lu une fois par passage de synchronisation (10 min de cache) ; vide si le flux est injoignable (repli sur LAST_UPDATE). */
export function datesRssInsee(lire: () => Promise<string> = async () => {
    const r = await fetch(URL_RSS_INSEE, { headers: { Accept: 'application/rss+xml, application/xml' } });
    if (!r.ok) throw new Error(`flux RSS INSEE : ${r.status}`);
    return r.text();
}): Promise<Map<string, string>> {
    if (!cache || Date.now() - cache.le > 10 * 60 * 1000) {
        cache = { le: Date.now(), dates: lire().then(lireRssInsee).catch(e => { console.warn('Flux RSS INSEE indisponible :', e); cache = null; return new Map(); }) };
    }
    return cache.dates;
}
