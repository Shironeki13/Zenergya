'use server';

import { exigerModule, requireUser } from '@/lib/auth/server';
import { gardePerimetre, requireUserDans } from '@/lib/auth/perimetre-server';
import { convertProformaToInvoice } from '@/services/firestore-admin';
import { archiveDocumentSafely } from '@/services/document-archive';
import { apercuFacturation, previewBatchBilling, type ApercuFacturation, type BatchRow } from '@/services/contract-billing-admin';

/** Transforme un proforma en facture définitive (numéro attribué côté serveur). */
export async function convertProforma(invoiceId: string): Promise<{ success: boolean; invoiceNumber?: string; error?: string }> {
    try {
        exigerModule(await requireUserDans('facture', invoiceId), 'facturation', 'factures', 'manuelle', 'groupee');
        const invoiceNumber = await convertProformaToInvoice(invoiceId);
        await archiveDocumentSafely('invoice', invoiceId);
        return { success: true, invoiceNumber };
    } catch (error) {
        console.error('convertProforma error:', error);
        return { success: false, error: error instanceof Error ? error.message : 'Conversion impossible.' };
    }
}

/** Aperçu de la facturation groupée (calculé au serveur, comme la facture). */
export async function previewBatchBillingAction(until: string): Promise<{ success: true; data: BatchRow[] } | { success: false; error: string }> {
    try {
        const u = await requireUser();
        exigerModule(u, 'facturation', 'manuelle', 'groupee');
        const contrats = await gardePerimetre(u).ids('contracts');
        const lignes = await previewBatchBilling(until);
        return { success: true, data: contrats ? lignes.filter(l => contrats.has(l.contractId)) : lignes };
    } catch (error) {
        return { success: false, error: error instanceof Error ? error.message : 'Aperçu impossible.' };
    }
}

/** Facturation manuelle : échéances dues d'un contrat jusqu'à une date (aujourd'hui par défaut). */
export async function apercuFacturationAction(contractId: string, jusquAu?: string): Promise<{ success: true; data: ApercuFacturation } | { success: false; error: string }> {
    try {
        exigerModule(await requireUserDans('contrat', contractId), 'facturation', 'manuelle', 'groupee');
        return { success: true, data: await apercuFacturation(contractId, jusquAu) };
    } catch (error) {
        return { success: false, error: error instanceof Error ? error.message : 'Aperçu impossible.' };
    }
}
