/**
 * Vérification d'une reprise, dans un Firestore d'essai (émulateur) : paramétrage minimal, import des 4 fichiers dans
 * l'ordre, puis échéances que la facturation proposerait à une date. Rien n'est écrit ailleurs.
 *   firebase emulators:exec --only firestore "tsx --require ./tests/setup-server.cjs scripts/reprise-cmi/verifier.ts <sortie> <correspondances.json> <date> [--existant]"
 * --existant : pas de paramétrage minimal, celui déjà présent est utilisé (ex. données de la démo).
 */
import { readFileSync } from 'fs';
import * as XLSX from 'xlsx';
import { adminDb } from '../../src/lib/firebase-admin';
import { applyImport } from '../../src/services/imports-admin';
import { loadBillingInput } from '../../src/services/contract-billing-admin';
import { getContract } from '../../src/services/firestore-admin';
import { dueInvoiceLines, vatTotals } from '../../src/lib/billing/contract-billing';

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Émulateur Firestore requis.');
const [sortie, fichierCorr, jour, option] = process.argv.slice(2);
const c = JSON.parse(readFileSync(fichierCorr, 'utf8'));
const set = (col: string, id: string, data: object) => adminDb.collection(col).doc(id).set(data);

(async () => {
    // Paramétrage minimal, d'après les correspondances.
    if (option !== '--existant') {
    await set('companies', 'v-soc', { code: c.societe, name: c.societe, siret: '00000000000000' });
    await set('agencies', 'v-ag', { name: c.agence, companyId: 'v-soc' });
    await set('sectors', 'v-sec', { name: c.secteur, agencyId: 'v-ag' });
    await set('typologies', 'v-typo', { name: 'Bailleur social' });
    for (const [code, type] of [['P2', 'P2'], ['P3', 'P3'], ['P3R', 'P3']]) await set('activities', `v-${code}`, { code, label: code, type, vatRateId: 'v-tva20' });
    for (const [i, n] of Object.values(c.periodicites as Record<string, string>).entries()) await set('schedules', `v-sch${i}`, { name: n });
    await set('terms', 'v-echu', { name: c.termes.echu }); await set('terms', 'v-echoir', { name: c.termes.echoir });
    await set('vatRates', 'v-tva20', { code: c.tva['20'], rate: 20 }); await set('vatRates', 'v-tva10', { code: c.tva['10'], rate: 10 });
    for (const code of new Set(Object.values(c.conditionsPaiement as Record<string, string>))) await set('paymentTerms', `v-pt-${code}`, { code, deadline: code, days: 45, endOfMonth: true });
        await set('users', 'v-adv', { name: 'ADV', email: c.responsableFacturation });
    }

    // Import des fichiers, dans l'ordre.
    for (const [f, entite] of [['1-Clients.xlsx', 'clients'], ['2-Contrats.xlsx', 'contracts'], ['3-Sites.xlsx', 'sites'], ['4-Prestations.xlsx', 'services']] as const) {
        const table = XLSX.utils.sheet_to_json<string[]>(XLSX.readFile(`${sortie}/${f}`).Sheets['Données'], { header: 1, raw: false, defval: '' });
        const r = await applyImport(entite, table, { fileName: f, by: 'verification' });
        console.log(`${f.padEnd(20)} créés ${r.created}, mis à jour ${r.updated}, erreurs ${r.errors.length}${r.errors.length ? ` — ${JSON.stringify(r.errors.slice(0, 3)).slice(0, 400)}` : ''}`);
        if (r.errors.length) process.exit(1);
    }

    // Échéances que la facturation proposerait.
    // Contrats du client repris uniquement (la base peut en contenir d'autres, ex. la démo).
    const lignesClients = XLSX.utils.sheet_to_json<Record<string, string>>(XLSX.readFile(`${sortie}/1-Clients.xlsx`).Sheets['Données'], { raw: false, defval: '' });
    const refClient = Object.entries(lignesClients[0]).find(([k]) => /^Réf\. externe/.test(k))?.[1];
    const client = (await adminDb.collection('clients').where('externalRef', '==', refClient).get()).docs[0];
    const contrats = await adminDb.collection('contracts').where('clientId', '==', client.id).get();
    let total = 0;
    for (const d of contrats.docs) {
        const k = await getContract(d.id);
        const due = dueInvoiceLines(await loadBillingInput(k!), [], jour);
        const ht = due.lines.reduce((s, l) => s + l.total, 0);
        total += ht;
        const periodes = [...new Set(due.lines.map(l => `${l.periodStartDate}→${l.periodEndDate}`))];
        console.log(`\n${k!.contractNumber} ${k!.label} : ${due.lines.length} ligne(s), ${ht.toFixed(2)} € HT, périodes ${periodes.join(', ')}`);
        console.log('   TVA :', vatTotals(due.lines).vatBreakdown.map(v => `${v.rate} % sur ${v.base.toFixed(2)} = ${v.amount.toFixed(2)}`).join(' ; '));
        const revisees = due.lines.filter(l => l.revision);
        if (revisees.length) {
            const r = revisees[0];
            const base = revisees.reduce((t, l) => t + (l.baseAmount ?? l.total), 0), revise = revisees.reduce((t, l) => t + l.total, 0);
            console.log(`   révision : ${revisees.length} ligne(s), ${base.toFixed(2)} € de base → ${revise.toFixed(2)} € révisé ; ${r.revision!.rule} au ${r.revision!.date}, coefficient ${r.revision!.coefficient}`
                + ` (${r.revision!.indices.map(i => `${i.code} ${i.value} [${i.periods.join(', ')}] / ${i.base} [${i.basePeriod}]`).join(' ; ')})`);
        }
        if (due.errors.length) console.log('   erreurs :', due.errors.slice(0, 3));
        if (due.warnings.length) console.log('   avertissements :', due.warnings.slice(0, 2));
    }
    console.log(`\nTotal HT proposé au ${jour} : ${total.toFixed(2)} €`);
    process.exit(0);
})();
