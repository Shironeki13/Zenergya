/** Référence affichée d'une facture : son numéro, sinon celle du proforma. */
export function referenceFacture(f: { id: string; invoiceNumber?: string | null; proformaNumber?: string | null }): string {
    return f.invoiceNumber || f.proformaNumber || `Proforma ${f.id.substring(0, 6)}`;
}
