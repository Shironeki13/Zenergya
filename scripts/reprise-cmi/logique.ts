/**
 * Reprise CMI → Zenergya (logique pure). À partir des exports CMI (contrats, clients), de la base contrathèque et des
 * factures (BigQuery), construit les tables des imports Zenergya (clients, contrats, sites, prestations) pour un client
 * payeur, et le rapport de reprise : d'où vient chaque valeur, ce qui manque, ce qui diverge, ce qui est écarté.
 *
 * Lecture des données CMI (constatée sur les exports) :
 * - le « client » CMI est le plus souvent un **site** ; le « client payeur » est le **client** ;
 * - un « contrat » CMI est une ligne par site et par activité : c'est une **prestation** Zenergya ;
 * - le marché (contrat Zenergya) se lit dans le libellé (« … - LOT 4 ») et la racine du code eOTP ;
 * - dans les factures, « date début / fin contrat » est la **période facturée** : la plus récente donne « facturé
 *   jusqu'au », donc la première période à facturer dans Zenergya ; le taux de TVA se déduit de TVA / HT.
 */

export type LigneCMI = {
    numeroClient: string; raisonSociale: string; contrat: string; activite: string; terme: string; periodicite: string;
    dateMes: string; dateFin: string; prochaineFacture: string; etat: string; libelle: string; montantAnnuel: number; montantBase: number;
    augmentation: number | null; eotp: string; payeur: string; raisonSocialePayeur?: string; descriptif: string; reglement: string; libelleReglement: string; agence: string;
};
export type ClientCMI = { numero: string; raisonSociale: string; adresse: string; codePostal: string; ville: string; siret: string; mail: string; payeur: string; famille: string };
export type BaseMarche = { client: string; localite: string; type: string; statut: string; prive: string; typologie: string; representePar: string; debut: string; fin: string; reconduction: string; tacite: string; montantP1: number; montantP2: number; montantP3: number; montantP3R: number; mailFacturation: string; mailTechnique: string; documents: { nom: string; lien: string }[]; dateEffet?: string; prestationsImpactees?: string };
export type FactureCMI = { contrat: string; activite: string; factureJusquAu: string; tauxTva: number | null };

/** Correspondances vers le paramétrage Zenergya (codes et libellés) : à régler avant l'import réel. */
export type Correspondances = {
    societe: string; agence: string; secteur: string; responsableFacturation: string;
    agences?: Record<string, string>;
    typeClient?: 'Public' | 'Privé';       // prime sur la contrathèque
    /** Présentation des factures des contrats : « par-site » = une facture par site (ex. CCAP « une facture par cité »). */
    facturation?: 'multi-site' | 'par-site' | 'global';
    typologie?: string;                    // prime sur la contrathèque
    conditionsPaiement: Record<string, string>;
    tva: Record<string, string>;           // taux → code (« 20 » → « TVA20 »)
    termes: { echu: string; echoir: string };
    periodicites: Record<string, string>;  // T → Trimestriel…
    activites: Record<string, string>;     // code CMI → code Zenergya (P2 → P2, 3R → P3R)
    /**
     * Révision par activité CMI (facultative). Le prix repris (montant annuel actuel, déjà révisé par CMI) devient le
     * prix de base, aux indices de base donnés (ceux de la dernière révision) ; Zenergya révise ensuite à chaque date
     * anniversaire.
     */
    revisions?: Record<string, {
        /** Indices de base « CODE@AAAA-MM » (valeur lue dans les indices paramétrés de Zenergya), plusieurs séparés par « + ». */
        regle: string; indicesBase: string; mois?: number; anniversaire?: string;
        /** Indices de base propres à un lot (n° de lot → « CODE@AAAA-MM »), prioritaires sur `indicesBase`. */
        indicesBaseParLot?: Record<string, string>;
        /**
         * Prix de base du marché (montant de base CMI) aux indices de base du marché (I0 de l'acte d'engagement) :
         * Zenergya recalcule toutes les révisions depuis l'origine. Sinon : prix actuel aux indices de la dernière révision.
         */
        depuisBase?: boolean;
    }>;
};

export const ACTIVITES_PHASE_1 = ['P2', 'P3', '3R'];
const ACTIF = ['Actif', 'Fin théorique', 'Non démarré'];
const A_COMPLETER = (quoi: string) => `À COMPLÉTER : ${quoi}`;

const date = (s: string): string => {            // « 1/7/2023 » → « 2023-07-01 »
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(s).trim());
    return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : (/^\d{4}-\d{2}-\d{2}/.test(String(s)) ? String(s).slice(0, 10) : '');
};
const lendemain = (j: string) => new Date(Date.parse(`${j}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
const racineEotp = (e: string) => String(e).trim().replace(/-\d{2}$/, '');
const num = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');
const norm = (s: string) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();

/** Numéro de lot lu dans un libellé (« 13 HABITAT - LOT 4 », « LOT 1 TECHNOPOLE ») ; null s'il n'y en a pas. */
export const numeroLot = (s: string) => /\bLOT\s*N?°?\s*(\d+)\b/i.exec(s)?.[1] ?? null;
/** N° de marché lu dans un descriptif (« … Marché n°2023-045 - LOT 4 »). */
export const numeroMarche = (s: string) => /march[ée]\s*n\s*°?\s*([0-9][0-9A-Z./-]*)/i.exec(s)?.[1]?.replace(/[-.]$/, '') ?? null;

/**
 * TVA d'une prestation d'après le taux constaté sur ses factures : un taux connu (20, 10, 5,5) ; un taux entre 10 et 20
 * est une TVA mixte, reprise en ventilation (12 % → 80 % à 10 %, 20 % à 20 %).
 */
export function tvaDepuisTaux(taux: number | null, codes: Record<string, string>): { tva?: string; ventilation?: string; remarque?: string } {
    if (taux === null || !Number.isFinite(taux)) return { remarque: 'taux de TVA inconnu (aucune facture)' };
    const exact = Object.keys(codes).find(t => Math.abs(Number(t.replace(',', '.')) - taux) < 0.05);
    if (exact) return { tva: codes[exact] };
    if (taux > 10 && taux < 20 && codes['10'] && codes['20']) {
        const a20 = Math.round((taux - 10) * 10 * 100) / 100;   // part à 20 % en %
        return { ventilation: `${codes['10']}=${num(100 - a20)} (logements); ${codes['20']}=${num(a20)}`, remarque: `TVA mixte constatée ${num(taux)} % : ventilation ${num(100 - a20)} % à 10 % / ${num(a20)} % à 20 % à confirmer` };
    }
    return { remarque: `taux de TVA ${num(taux)} % non reconnu` };
}

export type Constat = { niveau: 'bloquant' | 'attention' | 'info'; objet: string; texte: string };
export type Tables = { clients: Record<string, string>[]; contrats: Record<string, string>[]; sites: Record<string, string>[]; prestations: Record<string, string>[] };
export type Reprise = { tables: Tables; constats: Constat[]; resume: { lots: number; sites: number; prestations: number; montantAnnuel: number; ecartees: { activite: string; lignes: number; montant: number }[] } };

export function reprendre(p: {
    payeur: string; nomClient: string; lignes: LigneCMI[]; clients: ClientCMI[]; contratheque: BaseMarche[]; factures: FactureCMI[];
    correspondances: Correspondances; activites?: string[];
}): Reprise {
    const c = p.correspondances;
    const activites = p.activites ?? ACTIVITES_PHASE_1;
    const constats: Constat[] = [];
    const ajoute = (niveau: Constat['niveau'], objet: string, texte: string) => constats.push({ niveau, objet, texte });
    // Lignes du client : par n° de payeur, ou par raison sociale du payeur (plusieurs n° pour un même client).
    const nos = p.payeur.split(',').map(x => x.trim()).filter(Boolean);
    const actives = p.lignes.filter(l => ACTIF.includes(l.etat) && (nos.includes(l.payeur) || nos.includes(l.numeroClient) || norm(l.raisonSocialePayeur ?? '') === norm(p.nomClient)));
    const autresNos = [...new Set(actives.map(l => l.payeur).filter(x => x && !nos.includes(x)))];
    if (autresNos.length) ajoute('info', 'Client', `Lignes actives au n° de payeur ${autresNos.join(', ')} (même raison sociale) : reprises.`);
    const retenues = actives.filter(l => activites.includes(l.activite));
    const ecartees = Object.entries(actives.filter(l => !activites.includes(l.activite)).reduce<Record<string, { lignes: number; montant: number }>>((a, l) => {
        const x = (a[l.activite] ||= { lignes: 0, montant: 0 }); x.lignes++; x.montant += l.montantAnnuel; return a;
    }, {})).map(([activite, x]) => ({ activite, ...x }));
    for (const e of ecartees) ajoute('info', `Activité ${e.activite}`, `${e.lignes} ligne(s) active(s), ${num(e.montant)} € HT/an : hors de cette phase de reprise.`);
    const clientCmi = new Map(p.clients.map(k => [k.numero, k]));
    const facture = new Map(p.factures.map(f => [`${Number(f.contrat)}|${f.activite}`, f]));

    // Client : le payeur.
    const refClient = `CMI-${nos[0]}`;
    // Un même client a souvent plusieurs n° de payeur dans CMI : à défaut du n° des contrats, sa fiche par la raison sociale.
    const parNom = p.clients.filter(k => norm(k.raisonSociale) === norm(p.nomClient));
    const kPayeur = [...nos, ...autresNos].map(n => clientCmi.get(n)).find(Boolean) ?? parNom.find(k => k.siret) ?? parNom[0];
    if (![...nos, ...autresNos].some(n => clientCmi.get(n)) && kPayeur) ajoute('info', 'Client', `Fiche du payeur ${p.payeur} absente de la table clients CMI : reprise de la fiche n° ${kPayeur.numero} au même nom (adresse, SIRET). Autres n° au même nom : ${parNom.filter(k => k !== kPayeur).map(k => k.numero).join(', ') || 'aucun'}.`);
    const bases = p.contratheque.filter(b => b.type === 'BASE MARCHE' && norm(b.client) === norm(p.nomClient));
    const typo = bases[0]?.typologie || '';
    const prive = bases.map(b => b.prive.trim()).filter(Boolean);
    if (new Set(prive).size > 1) ajoute('attention', 'Client', `Privé / Public différent selon les documents de la contrathèque (${[...new Set(prive)].join(', ')}).`);
    if (!kPayeur) ajoute('bloquant', 'Client', `Le payeur ${p.payeur} n'est pas dans la table clients CMI : adresse et SIRET à compléter.`);
    if (!kPayeur?.siret) ajoute('bloquant', 'Client', 'SIRET absent : obligatoire pour la facturation électronique (à retrouver dans le répertoire des entreprises).');
    const typeClient = c.typeClient ?? (prive[0] === 'Public' ? 'Public' : 'Privé');
    if (c.typeClient && prive[0] && c.typeClient !== prive[0]) ajoute('info', 'Client', `Type de client repris « ${c.typeClient} » (correspondances) au lieu de « ${prive[0]} » (contrathèque) : contrathèque à corriger.`);
    if (!c.typeClient && /HABITAT|OPH|OFFICE PUBLIC/i.test(p.nomClient) && prive[0] === 'Privé') ajoute('attention', 'Client', 'Bailleur social noté « Privé » dans la contrathèque : un office public de l\'habitat est une entité publique (factures sur Chorus Pro) — à vérifier.');
    const reglement = actives[0]?.reglement ?? '';
    if (!c.conditionsPaiement[reglement]) ajoute('bloquant', 'Client', `Conditions de paiement CMI ${reglement} (« ${actives[0]?.libelleReglement} ») sans correspondance.`);
    const tables: Tables = { clients: [], contrats: [], sites: [], prestations: [] };
    tables.clients.push({
        externalRef: refClient, name: p.nomClient, clientType: typeClient, relation: 'Client', siret: kPayeur?.siret ?? '',
        address: kPayeur?.adresse || A_COMPLETER('adresse du client'), postalCode: kPayeur?.codePostal || A_COMPLETER('code postal'), city: kPayeur?.ville || A_COMPLETER('ville'),
        typology: c.typologie || typo || A_COMPLETER('typologie'), company: c.societe, agency: c.agences?.[actives[0]?.agence ?? ''] ?? c.agence, sector: c.secteur,
        representedBy: bases.find(b => b.representePar)?.representePar ?? '', paymentTerm: c.conditionsPaiement[reglement] ?? A_COMPLETER(`conditions de paiement (CMI ${reglement})`),
    });
    if (!bases.some(b => /@/.test(b.mailFacturation))) ajoute('bloquant', 'Contacts', 'Aucun e-mail de contact de facturation (contrathèque : non renseigné) : à obtenir avant d\'envoyer des factures.');

    // Révision par activité, posée sur le contrat (lot) et héritée par ses prestations.
    const revisionsLot = (L: LigneCMI[], lot: string | null) => [...new Set(L.map(l => l.activite))].filter(a => c.revisions?.[a]).map(a => {
        const r = c.revisions![a];
        return `${c.activites[a] ?? a} = ${r.regle}, ${(lot && r.indicesBaseParLot?.[lot]) || r.indicesBase}, ${r.anniversaire ?? ''}, ${r.mois ?? 12}`;
    }).join(' | ');
    // Codes eOTP par activité du lot : le plus fréquent ; plusieurs codes pour une activité → constat.
    const analytiqueLot = (L: LigneCMI[]) => [...new Set(L.map(l => l.activite))].map(a => {
        const freq = [...L.filter(l => l.activite === a && l.eotp?.trim()).reduce((m, l) => m.set(l.eotp.trim(), (m.get(l.eotp.trim()) ?? 0) + 1), new Map<string, number>())].sort((x, y) => y[1] - x[1]);
        if (freq.length > 1) ajoute('attention', `Analytique ${c.activites[a] ?? a}`, `Plusieurs codes eOTP pour l'activité dans le lot (${freq.map(([k, n]) => `${k} × ${n}`).join(', ')}) : ${freq[0][0]} retenu pour la prestation ; les autres sont à porter au niveau site si besoin.`);
        return freq[0] ? `${c.activites[a] ?? a} = ${freq[0][0]}` : '';
    }).filter(Boolean).join(' | ');
    // Contrats : un par lot (libellé + racine eOTP).
    const lots = new Map<string, LigneCMI[]>();
    for (const l of retenues) { const k = `${l.libelle}|${racineEotp(l.eotp)}`; lots.set(k, [...(lots.get(k) ?? []), l]); }
    let montantTotal = 0, nbPrestations = 0;
    const sitesVus = new Set<string>();
    const sansAdresse: string[] = [];
    for (const [, L] of [...lots].sort(([a], [b]) => a.localeCompare(b))) {
        const lot = numeroLot(L[0].libelle);
        const marche = L.map(l => numeroMarche(l.descriptif)).find(Boolean) ?? null;
        const base = bases.find(b => lot && numeroLot(b.localite) === lot);
        const refContrat = racineEotp(L[0].eotp);
        const nomLot = base ? base.localite : L[0].libelle;
        // Dates du lot : les plus fréquentes parmi ses lignes (une ligne peut ne pas avoir de date de fin).
        const frequente = (vals: string[]) => [...vals.filter(Boolean).reduce((m, v) => m.set(v, (m.get(v) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
        const debut = frequente(L.map(l => date(l.dateMes))), fin = frequente(L.map(l => date(l.dateFin)));
        const objet = `Contrat ${nomLot}`;
        if (!base) ajoute('attention', objet, 'Pas de base marché correspondante dans la contrathèque (rapprochement par n° de lot).');
        if (base && (date(base.debut) !== debut || date(base.fin) !== fin)) ajoute('attention', objet, `Dates différentes : CMI du ${debut} au ${fin}, contrathèque du ${date(base.debut)} au ${date(base.fin)}. Reprise : dates CMI (celles de la facturation).`);
        const montants = (act: string) => L.filter(l => l.activite === act).reduce((s, l) => s + l.montantBase, 0);
        // Montants de base du marché : contrathèque face à la somme des montants de base CMI du lot.
        for (const [act, cq] of [['P2', base?.montantP2], ['P3', base?.montantP3], ['3R', base?.montantP3R]] as const) {
            if (!cq) continue;
            const cmi = montants(act), ecart = cmi ? Math.abs(cq - cmi) / cmi : 1;
            if (ecart > 0.001) ajoute(ecart > 0.1 ? 'attention' : 'info', objet, `${c.activites[act] ?? act} : montant de base ${num(cq)} € HT/an dans la contrathèque, ${num(cmi)} € dans CMI (écart ${Math.round(ecart * 100)} %)${ecart > 0.1 ? ' — montant de la contrathèque repris dans le contrat, à vérifier' : ''}.`);
        }
        const acts = [...new Set(L.map(l => c.activites[l.activite] ?? l.activite))];
        tables.contrats.push({
            externalRef: refContrat, analyticExternal: refContrat, client: refClient,
            label: `${nomLot}${marche ? ` — Marché n° ${marche}` : ''}`, company: c.societe, billingManager: c.responsableFacturation,
            startDate: debut, endDate: fin, status: 'Actif', marketType: tables.clients[0].clientType, activities: acts.join('; '),
            ...(base?.montantP2 ? { baseAmountP2: num(base.montantP2) } : {}), ...(base?.montantP3 ? { baseAmountP3: num(base.montantP3) } : {}), ...(base?.montantP3R ? { baseAmountP3R: num(base.montantP3R) } : {}),
            billingSchedule: c.periodicites[L.find(l => l.activite === 'P2')?.periodicite ?? L[0].periodicite] ?? '', invoicingType: c.facturation === 'par-site' ? 'Une facture par site' : c.facturation === 'global' ? 'Globale' : 'Multi-site',
            renewal: base?.reconduction === 'OUI' ? 'oui' : 'non', tacitRenewal: base?.tacite === 'OUI' ? 'oui' : 'non',
            signedByCompany: 'oui', signedByClient: 'oui', paymentTerm: '',
            ...(revisionsLot(L, lot) && { revisions: revisionsLot(L, lot) }),
            // Analytique des prestations (activités) : eOTP CMI de l'activité, le même sur tous les sites.
            ...(analytiqueLot(L) && { analyticActivites: analytiqueLot(L) }),
            ...(base?.documents.length ? { documents: base.documents.filter(d => d.lien).map(d => `${d.nom.replace(/[;:]/g, ' ').trim()} : ${lienRepare(d.lien)}`).join(' ; ') } : {}),
        });
        // Sites : le « client » CMI de chaque ligne (y compris le site technique du lot, qui porte le P3 / P3R).
        for (const n of [...new Set(L.map(l => l.numeroClient))]) {
            if (sitesVus.has(n)) continue;
            sitesVus.add(n);
            const k = clientCmi.get(n);
            const nom = L.find(l => l.numeroClient === n)!.raisonSociale.trim();
            const technique = /^LOT\s*\d+$/i.test(nom);
            if (technique) ajoute('attention', `Site ${nom}`, `Site technique du lot (CMI ${n}) : porte ${L.filter(l => l.numeroClient === n).map(l => l.activite).join(', ')} pour l'ensemble du lot. Gardé tel quel ; à décider : le garder, ou répartir ces montants sur les sites.`);
            if (!k?.codePostal) sansAdresse.push(nom);
            tables.sites.push({
                externalRef: `CMI-${n}`, client: refClient, contract: refContrat, name: technique ? `${nomLot} — ensemble du lot` : nom, siteNumber: n,
                address: k?.adresse || A_COMPLETER('adresse du site'), postalCode: k?.codePostal ?? '', city: k?.ville ?? '',
            });
        }
        // Prestations : une par ligne CMI.
        for (const l of L) {
            const f = facture.get(`${Number(l.contrat)}|${l.activite}`);
            const objetP = `Prestation ${l.activite} — ${l.raisonSociale.trim()} (CMI ${l.contrat})`;
            const tva = tvaDepuisTaux(f?.tauxTva ?? null, c.tva);
            if (tva.remarque) ajoute(tva.tva || tva.ventilation ? 'info' : 'bloquant', objetP, tva.remarque);
            const periodicite = c.periodicites[l.periodicite];
            if (!periodicite) ajoute('bloquant', objetP, `Périodicité CMI « ${l.periodicite} » non gérée par Zenergya (mensuel, trimestriel, semestriel, annuel).`);
            const depart = f?.factureJusquAu ? lendemain(f.factureJusquAu) : date(l.prochaineFacture) || debut;
            if (!f) ajoute('attention', objetP, `Aucune facture trouvée : début de facturation pris à la date de prochaine facture CMI (${depart}).`);
            if (f && date(l.prochaineFacture) && l.terme === 'Echu' && date(l.prochaineFacture) < depart) ajoute('attention', objetP, `Prochaine facture CMI (${date(l.prochaineFacture)}) antérieure au début reconstitué (${depart}).`);
            if (f && f.factureJusquAu < '2026-01-01') ajoute('attention', objetP, `Dernière période facturée terminée le ${f.factureJusquAu} : retard de facturation, ou facturé autrement ? À vérifier avant de reprendre.`);
            montantTotal += l.montantAnnuel; nbPrestations++;
            const rev = c.revisions?.[l.activite];
            const indicesBase = rev ? (lot && rev.indicesBaseParLot?.[lot]) || rev.indicesBase : '';
            tables.prestations.push({
                externalRef: `CMI-${l.contrat}`, site: `CMI-${l.numeroClient}`, activity: c.activites[l.activite] ?? l.activite,
                label: l.descriptif.replace(/\s+/g, ' ').trim().slice(0, 120),
                startDate: depart, endDate: fin, price: num(rev?.depuisBase ? l.montantBase : l.montantAnnuel), schedule: periodicite ?? '', term: l.terme === 'Echu' ? c.termes.echu : c.termes.echoir,
                vatRate: tva.tva ?? '', vatSplit: tva.ventilation ?? '', isActive: 'oui',
                comment: `Reprise CMI : contrat ${l.contrat}, montant de base ${num(l.montantBase)} €, augmentation cumulée ${l.augmentation ?? 0} % — ${rev ? `révision ${rev.regle} du contrat à partir du ${rev.depuisBase ? 'prix de base du marché' : 'prix actuel'} (indices de base ${indicesBase})` : 'révision à paramétrer (formule et indices de base absents de CMI)'}.`,
            });
        }
    }
    if (sansAdresse.length) ajoute('attention', 'Adresses des sites', `${sansAdresse.length} site(s) sans adresse postale dans CMI (la table clients ne porte souvent que l'agence du client) : à compléter — elle s'imprime en lieu d'exécution sur les factures. Source possible : l'inventaire ou la DPGF du marché (contrathèque), ou TWIMM. Ex. : ${sansAdresse.slice(0, 4).join(', ')}.`);
    const revisees = new Set(Object.keys(c.revisions ?? {}).map(a => c.activites[a] ?? a));
    const sansRevision = [...new Set(tables.prestations.map(x => x.activity).filter(a => !revisees.has(a)))];
    const avecRevision = Object.entries(c.revisions ?? {}).filter(([a]) => tables.prestations.some(x => x.activity === (c.activites[a] ?? a)));
    for (const [a, r] of avecRevision) ajoute('info', 'Révision des prix', `${c.activites[a] ?? a} : règle ${r.regle}, indices de base ${r.indicesBase}, révision tous les ${r.mois ?? 12} mois${r.anniversaire ? ` au ${r.anniversaire}` : ''}${r.indicesBaseParLot ? ` (par lot : ${Object.entries(r.indicesBaseParLot).map(([k, v]) => `lot ${k} ${v}`).join(', ')})` : ''} ; ${r.depuisBase ? 'prix de base du marché (montant de base CMI), révisions recalculées depuis l\'origine' : 'le prix repris (déjà révisé par CMI) sert de prix de base'}.`);
    if (sansRevision.length) ajoute('attention', 'Révision des prix', `${sansRevision.join(', ')} : CMI ne contient ni formule ni indices de base : les prestations sont reprises au montant annuel actuel (déjà révisé), sans révision. Formules et I0 à renseigner avant la prochaine date anniversaire (contrats, CCAP, BPU de la contrathèque).`);
    for (const b of bases) for (const d of b.documents) ajoute('info', `Documents ${b.localite}`, `${d.nom} : ${d.lien}`);
    return { tables, constats, resume: { lots: lots.size, sites: sitesVus.size, prestations: nbPrestations, montantAnnuel: Math.round(montantTotal * 100) / 100, ecartees } };
}

/** Lien de document de la contrathèque réparé (points perdus : « drivegooglecom » → « drive.google.com »). */
export function lienRepare(s: string): string {
    return String(s).trim().replace(/^https:\/\/drivegooglecom\//i, 'https://drive.google.com/').replace(/^https:\/\/docsgooglecom\//i, 'https://docs.google.com/');
}
