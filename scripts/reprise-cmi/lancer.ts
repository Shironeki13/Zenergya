/**
 * Reprise CMI → fichiers d'import Zenergya, à blanc (rien n'est écrit dans Zenergya).
 *   npx tsx scripts/reprise-cmi/lancer.ts <dossier des sources> <payeur> "<nom du client>" <dossier de sortie> [correspondances.json]
 * Sorties : 1-Clients.xlsx, 2-Contrats.xlsx, 3-Sites.xlsx, 4-Prestations.xlsx (onglet « Données », en-têtes des modèles
 * d'import) et rapport.md. Sans fichier de correspondances, un modèle est écrit dans le dossier de sortie.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import * as XLSX from 'xlsx';
import { IMPORT_ENTITIES } from '../../src/lib/imports/definitions';
import { enteteModele } from '../../src/lib/imports/engine';
import { lienRepare, reprendre, type BaseMarche, type ClientCMI, type Correspondances, type FactureCMI, type LigneCMI } from './logique';

const [sources, payeur, nomClient, sortie, fichierCorr] = process.argv.slice(2);
if (!sources || !payeur || !nomClient || !sortie) { console.error('Usage : lancer.ts <sources> <payeur> "<nom du client>" <sortie> [correspondances.json]'); process.exit(1); }
mkdirSync(sortie, { recursive: true });

const MODELE: Correspondances = {
    societe: 'À COMPLÉTER : code société (ex. VEF)', agence: 'À COMPLÉTER : agence', secteur: 'À COMPLÉTER : secteur', responsableFacturation: 'À COMPLÉTER : e-mail ADV',
    agences: {}, conditionsPaiement: { 210: '30J', 206: '45FDM' }, tva: { 20: 'TVA20', 10: 'TVA10', '5,5': 'TVA5,5' },
    termes: { echu: 'Terme échu', echoir: 'À échoir' }, periodicites: { M: 'Mensuel', T: 'Trimestriel', S: 'Semestriel', A: 'Annuel' },
    activites: { P2: 'P2', P3: 'P3', '3R': 'P3R' },
};
let corr = MODELE;
if (fichierCorr && existsSync(fichierCorr)) corr = { ...MODELE, ...JSON.parse(readFileSync(fichierCorr, 'utf8')) };
else writeFileSync(`${sortie}/correspondances.modele.json`, JSON.stringify(MODELE, null, 2));

const table = (f: string) => { const v = (JSON.parse(readFileSync(`${sources}/${f}`, 'utf8')).values ?? []) as unknown[][]; return { h: (v[0] ?? []).map(x => String(x).replace(/\n/g, ' ').trim()), lignes: v.slice(1).filter(r => r.some(c => String(c).trim())) }; };
const val = (h: string[], r: unknown[], k: string) => { const i = h.indexOf(k); return i < 0 ? '' : String(r[i] ?? '').trim(); };
const nombre = (s: string) => { const n = Number(String(s).replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };

const ct = table('contrats.json');
const lignes: LigneCMI[] = ct.lignes.map(r => {
    const v = (k: string) => val(ct.h, r, k);
    return {
        numeroClient: v('Numéro de client'), raisonSociale: v('Raison sociale'), contrat: v('Contrat'), activite: v('Activité'), terme: v('Facturation'), periodicite: v('Périodicité'),
        dateMes: v('Date M.E.S.'), dateFin: v('Date de fin'), prochaineFacture: v('Date prochaine facture'), etat: v('Etat'), libelle: v('Libellé'),
        montantAnnuel: nombre(v('Montant annuel Non proratisé')), montantBase: nombre(v('Montant de base')), augmentation: v("Pourcentage global d'augmentation") ? nombre(v("Pourcentage global d'augmentation")) : null,
        eotp: v('Code eOTP'), payeur: v('Client payeur'), raisonSocialePayeur: v('Raison sociale payeur'), descriptif: v('Descriptif contrat'), reglement: v('Règlement'), libelleReglement: v('Libellé règlement'), agence: v('Agence'),
    };
});
const cl = table('clients.json');
const clients: ClientCMI[] = cl.lignes.map(r => {
    const v = (k: string) => val(cl.h, r, k);
    return { numero: v('Numéro'), raisonSociale: v('Raison Sociale'), adresse: [v('Rue 1'), v('Rue 2'), v('Rue 3')].filter(Boolean).join(', '), codePostal: v('CP'), ville: v('Ville'), siret: v('Code SIREN / SIRET').replace(/\s/g, ''), mail: v('Mail contact'), payeur: v('Payeur'), famille: v('Famille') };
});
const cq = table('contratheque.json');
const DOCS = ['CONTRAT (ou équivalent)', 'CCAP', 'CCTP', 'DPGF (excel)', 'DPGF (PDF)', 'BPU (excel)', 'BPU (PDF)', 'Notification'];
const contratheque: BaseMarche[] = cq.lignes.map(r => {
    // Colonnes répétées (Client, Localité…) : la première renseignée.
    const v = (k: string) => { for (let i = 0; i < cq.h.length; i++) if (cq.h[i] === k && String(r[i] ?? '').trim()) return String(r[i]).trim(); return ''; };
    return {
        client: v('Client'), localite: v('Localité / Nom du site / Spécificité'), type: v('Type de document contractuel'), statut: v('Statut'), prive: v('Privé / Public'), typologie: v('Typologie client'),
        representePar: v('Représenté par'), debut: v('Contrat - Date de démarrage'), fin: v('Date de fin'), reconduction: v('Reconduction'), tacite: v('Tacite Reconduction'),
        montantP1: nombre(v('Montant base marché prestation P1 € HTVA / an')), montantP2: nombre(v('Montant base marché prestation P2 € HTVA / an')), montantP3: nombre(v('Montant base marché prestation P3 € HTVA / an')), montantP3R: nombre(v('Montant base marché prestation P3R € HTVA / an')),
        mailFacturation: v('Contact Facturation (mail)'), mailTechnique: v('Contact Technique (mail)'),
        documents: DOCS.map(nom => ({ nom, lien: lienRepare(v(nom)) })).filter(d => /^https:\/\//.test(d.lien)),
    };
});
const fac = readFileSync(`${sources}/factures.csv`, 'utf8').trim().split('\n');
const fh = fac[0].split(',');
const factures: FactureCMI[] = fac.slice(1).map(l => { const x = l.split(','); const g = (k: string) => x[fh.indexOf(k)] ?? ''; return { contrat: g('contrat'), activite: g('activite'), factureJusquAu: g('facture_jusqu_au'), tauxTva: g('taux_tva') ? Number(g('taux_tva')) : null }; });

const r = reprendre({ payeur, nomClient, lignes, clients, contratheque, factures, correspondances: corr });

// Fichiers d'import : colonnes du modèle Zenergya utilisées, dans l'ordre du modèle.
const ecrire = (nom: string, entite: keyof typeof IMPORT_ENTITIES, rows: Record<string, string>[]) => {
    const champs = IMPORT_ENTITIES[entite].fields.filter(f => rows.some(x => x[f.key] !== undefined && x[f.key] !== ''));
    const ws = XLSX.utils.aoa_to_sheet([champs.map(enteteModele), ...rows.map(x => champs.map(f => x[f.key] ?? ''))]);
    ws['!cols'] = champs.map(() => ({ wch: 24 }));
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Données');
    XLSX.writeFile(wb, `${sortie}/${nom}`);
    return { nom, lignes: rows.length, colonnes: champs.length };
};
const fichiers = [ecrire('1-Clients.xlsx', 'clients', r.tables.clients), ecrire('2-Contrats.xlsx', 'contracts', r.tables.contrats), ecrire('3-Sites.xlsx', 'sites', r.tables.sites), ecrire('4-Prestations.xlsx', 'services', r.tables.prestations)];

// Rapport.
const niveaux = { bloquant: '⛔ À compléter avant l\'import', attention: '⚠️ À vérifier', info: 'ℹ️ Pour information' } as const;
const md: string[] = [
    `# Reprise CMI — ${nomClient} (payeur ${payeur})`, '', `Généré le ${new Date().toLocaleString('fr-FR')} — à blanc : rien n'est écrit dans Zenergya.`, '',
    '## Résumé', '', `- ${r.resume.lots} contrat(s) (un par lot), ${r.resume.sites} site(s), ${r.resume.prestations} prestation(s), ${r.resume.montantAnnuel.toLocaleString('fr-FR')} € HT/an repris.`,
    ...r.resume.ecartees.map(e => `- Écarté de cette phase : ${e.activite}, ${e.lignes} ligne(s), ${Math.round(e.montant).toLocaleString('fr-FR')} € HT/an.`), '',
    '## Fichiers', '', ...fichiers.map(f => `- \`${f.nom}\` : ${f.lignes} ligne(s), ${f.colonnes} colonne(s)`), '',
    'Ordre d\'import (Paramétrage › Imports) : Clients → Contrats → Sites → Prestations. Les liens se font par la colonne « Réf. externe » (CMI-…, eOTP).', '',
];
for (const n of ['bloquant', 'attention', 'info'] as const) {
    const cs = r.constats.filter(x => x.niveau === n);
    if (!cs.length) continue;
    md.push(`## ${niveaux[n]} (${cs.length})`, '');
    const parObjet = new Map<string, string[]>();
    for (const x of cs) parObjet.set(x.objet, [...(parObjet.get(x.objet) ?? []), x.texte]);
    for (const [o, t] of parObjet) md.push(`- **${o}** : ${t.join(' ')}`);
    md.push('');
}
writeFileSync(`${sortie}/rapport.md`, md.join('\n'));
console.log(md.slice(0, 12).join('\n'));
console.log(`\nConstats : ${r.constats.filter(x => x.niveau === 'bloquant').length} bloquant(s), ${r.constats.filter(x => x.niveau === 'attention').length} à vérifier, ${r.constats.filter(x => x.niveau === 'info').length} pour information.`);
