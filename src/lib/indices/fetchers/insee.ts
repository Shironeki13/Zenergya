import * as cheerio from 'cheerio';
import { IndexFetchResult, IndexFetcher } from '../types';
import { estProvisoire } from '../publication';
import { datesRssInsee, jourParisDe } from './insee-rss';

/**
 * INSEE period SDMX (e.g. "2024-01", "2024-Q1", "2024-S1", "2024") to YYYY-MM
 */
function inseePeriodToMonth(period: string): string {
    // Monthly: "2024-06" -> "2024-06"
    if (/^\d{4}-\d{2}$/.test(period)) {
        return period;
    }

    // Quarterly: "2024-Q1" -> "2024-01", "2024-Q2" -> "2024-04"
    const qMatch = period.match(/^(\d{4})-Q([1-4])$/);
    if (qMatch) {
        const year = qMatch[1];
        const q = parseInt(qMatch[2]!);
        const month = String((q - 1) * 3 + 1).padStart(2, '0');
        return `${year}-${month}`;
    }

    // Semestrial: "2024-S1" -> "2024-01", "2024-S2" -> "2024-07"
    const sMatch = period.match(/^(\d{4})-S([1-2])$/);
    if (sMatch) {
        const year = sMatch[1];
        const s = parseInt(sMatch[2]!);
        const month = s === 1 ? '01' : '07';
        return `${year}-${month}`;
    }

    // Annual: "2024" -> "2024-01"
    const yMatch = period.match(/^(\d{4})$/);
    if (yMatch) {
        return `${yMatch[1]}-01`;
    }

    return period;
}

/**
 * `dataflow` : jeu de données BDM de la série (vérifié), pour lire sa date de publication dans le flux RSS de l'INSEE.
 */
export function createInseeFetcher(code: string, idbank: string, options: { arretee?: boolean; dataflow?: string; idFamille?: string } = {}): IndexFetcher {
    return {
        code,
        famille: 'statistique',
        ...(options.arretee && { arretee: true }),
        fetch: async (): Promise<IndexFetchResult[]> => {
            // Toutes les informations (pas seulement les valeurs) : date de mise à jour de la série et statut des observations.
            const url = `https://bdm.insee.fr/series/sdmx/data/SERIES_BDM/${idbank}?lastNObservations=24`;

            const response = await fetch(url, {
                headers: {
                    'Accept': 'application/vnd.sdmx.structurespecificdata+xml;version=2.1'
                }
            });

            if (!response.ok) {
                throw new Error(`Failed to fetch INSEE ${code} (${idbank}): ${response.statusText}`);
            }

            const xml = await response.text();
            const $ = cheerio.load(xml, { xmlMode: true });

            const results: IndexFetchResult[] = [];
            // Date de dernière mise à jour de la série : celle où sa valeur la plus récente a été publiée.
            const serie = $('Series, [local-name="Series"]').first();
            const miseAJour = serie.attr('LAST_UPDATE') || serie.attr('last_update') || undefined;
            // Flux RSS : publication du jeu de données (date et heure), retenue si elle tombe le jour de la mise à jour de la série.
            const flux = options.idFamille || options.dataflow ? await datesRssInsee() : undefined;
            const rss = (options.idFamille && flux?.get(options.idFamille)) || (options.dataflow && flux?.get(options.dataflow)) || undefined;
            const rssRetenu = rss && miseAJour && jourParisDe(rss) === miseAJour.slice(0, 10) ? rss : undefined;

            // Improved parsing for SDMX XML with namespaces
            const observations = $('Obs, [local-name="Obs"]');
            console.log(`INSEE ${code}: Found ${observations.length} observations`);

            observations.each((_: number, el: any) => {
                // Try multiple ways to get the attributes (with and without namespaces)
                const period = $(el).attr('TIME_PERIOD') || $(el).attr('time_period') || el.attribs?.TIME_PERIOD;
                const valueStr = $(el).attr('OBS_VALUE') || $(el).attr('obs_value') || el.attribs?.OBS_VALUE;

                if (period && valueStr) {
                    const value = parseFloat(valueStr.replace(',', '.'));
                    if (!isNaN(value)) {
                        const qualite = $(el).attr('OBS_QUAL') || el.attribs?.OBS_QUAL;
                        const jo = $(el).attr('DATE_JO') || el.attribs?.DATE_JO;
                        results.push({
                            period: inseePeriodToMonth(period),
                            value,
                            source: 'INSEE SDMX (bdm.insee.fr)',
                            ...(rssRetenu ? { publishedAt: jourParisDe(rssRetenu), publieLe: rssRetenu, origineDate: 'rss' as const } : miseAJour && { publishedAt: miseAJour, origineDate: 'source' as const }),
                            ...(jo && /^\d{4}-\d{2}-\d{2}/.test(jo) && { dateJO: jo.slice(0, 10) }),
                            ...(qualite && { provisoire: estProvisoire(qualite) }),
                        });
                    }
                }
            });

            // Sort by period descending
            return results.sort((a, b) => b.period.localeCompare(a.period));
        }
    };
}
