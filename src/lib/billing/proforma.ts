import { randomInt } from 'crypto';

/** Alphabet sans caractères ambigus (0/O, 1/I/L). */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/**
 * Référence d'un proforma : « PRO-AAAAMM-XXXXXX », tirée au hasard. Elle n'a aucun lien avec la numérotation des
 * factures (aucun compteur consommé) : le numéro définitif n'est attribué qu'à la conversion en facture.
 */
export function numeroProforma(date = new Date(), tirage: (n: number) => number = randomInt): string {
    const mois = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}`;
    let code = '';
    for (let i = 0; i < 6; i++) code += ALPHABET[tirage(ALPHABET.length)];
    return `PRO-${mois}-${code}`;
}
