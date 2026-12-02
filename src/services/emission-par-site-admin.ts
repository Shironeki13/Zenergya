import { apercuFacturation, prepareContractInvoice } from '@/services/contract-billing-admin';
import { createInvoice } from '@/services/firestore-admin';
import { archiveDocumentSafely } from '@/services/document-archive';
import { cochable } from '@/lib/billing/selection';
import type { GenerateInvoiceInput, GenerateInvoiceOutput } from '@/lib/types';

/**
 * Contrat « une facture par site » (ex. « une facture par cité ») : les échéances retenues sont réparties par site et
 * chaque site reçoit sa facture, comme si on facturait un seul site à la fois. Numéro, contrôle de double facturation
 * et archivage : facture par facture. Sans sélection (facturation groupée), toute échéance bloquée arrête le contrat.
 */
export async function emettreParSite(input: GenerateInvoiceInput, invoiceDate: string): Promise<GenerateInvoiceOutput> {
    const { contractId, isProforma, until, selection } = input;
    const apercu = await apercuFacturation(contractId, until ?? invoiceDate);
    if (apercu.blocages.length) return { success: false, error: `Facture impossible : ${apercu.blocages.join(' ')}` };
    const dues = apercu.echeances;
    if (!selection) {
        const bloquees = dues.filter(e => e.blocage);
        if (bloquees.length) return { success: false, error: `Facture impossible : ${bloquees.map(e => e.blocage!.message).join(' ')}` };
    }
    const retenues = selection ? dues.filter(e => selection.includes(e.id)) : dues.filter(e => !e.blocage && cochable(dues, e));
    if (!retenues.length) return { success: false, error: selection ? 'Aucune échéance sélectionnée.' : 'Rien à facturer à cette date.' };
    const parSite = new Map<string, { nom: string; ids: string[] }>();
    for (const e of retenues) {
        const id = e.siteIds[0] ?? '';
        const g = parSite.get(id) ?? { nom: e.site, ids: [] };
        g.ids.push(e.id);
        parSite.set(id, g);
    }
    const emises: { invoiceId: string; invoiceNumber?: string; site: string }[] = [];
    for (const [siteId, g] of [...parSite].sort((a, b) => a[1].nom.localeCompare(b[1].nom, 'fr'))) {
        try {
            const { invoice, company, billingVersion } = await prepareContractInvoice(contractId, invoiceDate, { isProforma, until, selection: g.ids, site: { id: siteId, name: g.nom } });
            const saved = await createInvoice(invoice, company, { contractId, billingVersion });
            if (!isProforma) await archiveDocumentSafely('invoice', saved.id);
            emises.push({ invoiceId: saved.id, ...(saved.invoiceNumber && { invoiceNumber: saved.invoiceNumber }), site: g.nom });
        } catch (e) {
            const message = e instanceof Error ? e.message : 'erreur inconnue';
            // Les factures déjà émises restent émises : on dit lesquelles, et où ça s'est arrêté.
            return { success: false, error: `Site ${g.nom} : ${message}${emises.length ? ` (${emises.length} facture(s) déjà émise(s) : ${emises.map(x => x.invoiceNumber ?? x.site).join(', ')})` : ''}`, ...(emises.length && { invoices: emises }) };
        }
    }
    return { success: true, invoiceId: emises[0].invoiceId, ...(emises[0].invoiceNumber && { invoiceNumber: emises[0].invoiceNumber }), invoices: emises };
}
