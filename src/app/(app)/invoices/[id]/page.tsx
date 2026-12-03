
'use client';

import { AccesRefuse, useHorsPerimetre } from '@/components/perimetre/acces';
import Link from 'next/link';
import { notFound, useParams } from 'next/navigation';
import React, { useEffect, useMemo, useState } from 'react';
import { getInvoice, getCompanies, getClient } from '@/services/firestore';
import type { Invoice, Client, Company, InvoiceStatus, InvoiceLineItem } from '@/lib/types';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { ChevronLeft, Mail, FileDown, FileSpreadsheet, Loader2, MinusCircle, Paperclip } from 'lucide-react';
import { LIBELLE_ORIGINE, mo } from '@/lib/billing/pieces-jointes';
import { EmissionAvoirs } from '@/components/billing/emission-avoirs';
import { aAnnexeP1 } from '@/lib/billing/p1-annexe';
import { Logo } from '@/components/logo';
import { Separator } from '@/components/ui/separator';
import { referenceFacture } from '@/lib/billing/reference';

export default function InvoiceDetailPage() {
  const params = useParams();
  const invoiceId = params.id as string;

  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [client, setClient] = useState<Client | null>(null);
  const [company, setCompany] = useState<Company | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [avoirOuvert, setAvoirOuvert] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    async function fetchData() {
      try {
        if (!invoiceId) return;
        const invoiceData = await getInvoice(invoiceId);
        if (!invoiceData) {
          notFound();
          return;
        }
        setInvoice(invoiceData);

        const [clientData, companiesData] = await Promise.all([
          getClient(invoiceData.clientId),
          getCompanies(),
        ]);

        if (!clientData) {
          console.error("Client not found for this invoice.");
          setClient(null);
        } else {
          setClient(clientData);
        }
        
        // Société émettrice : celle enregistrée sur la facture, sinon celle du client (factures antérieures).
        const companyId = invoiceData.companyId || clientData?.companyId;
        const issuingCompany = companiesData?.find(c => c.id === companyId)
          ?? (companiesData?.length === 1 ? companiesData[0] : undefined);
        if (issuingCompany) {
            setCompany(issuingCompany);
        } else {
            console.error("Issuing company not found for this invoice.");
        }

      } catch (error) {
        console.error("Failed to fetch invoice data:", error);
      } finally {
        setIsLoading(false);
      }
    }
    fetchData();
  }, [invoiceId, version]);
  
  // PDF officiel : copie archivée à l'émission (généré à la demande pour un proforma).
  const handleOpenPdf = () => {
    if (!invoice) return;
    window.open(`/api/documents/invoices/${invoice.id}`, '_blank');
  };

  const groupedLineItems = useMemo(() => {
    if (!invoice) return {};
    return invoice.lineItems.reduce((acc, item) => {
        const key = item.activityCode || 'divers';
        if (!acc[key]) {
            acc[key] = [];
        }
        acc[key].push(item);
        return acc;
    }, {} as Record<string, InvoiceLineItem[]>);
  }, [invoice]);

  // Périmètre : la fiche d'un client hors des sociétés, agences et secteurs de l'utilisateur ne s'affiche pas.
  const horsPerimetre = useHorsPerimetre(invoice?.clientId);
  if (horsPerimetre) return <AccesRefuse objet="Cette facture" />;
  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!invoice) {
    return <div>Facture non trouvée.</div>;
  }
  
  if (!company) {
    return <div>Erreur: Aucune société configurée.</div>;
  }
  
  if (!client) {
    return <div>Erreur: Client non trouvé pour cette facture.</div>;
  }

  const getBadgeVariant = (status: InvoiceStatus) => {
    switch (status) {
      case 'paid':
        return 'secondary';
      case 'due':
        return 'outline';
      case 'overdue':
        return 'destructive';
      case 'proforma':
        return 'default'
      default:
        return 'default';
    }
  };
  
  const translateStatus = (status: InvoiceStatus) => {
    switch (status) {
      case 'paid':
        return 'Payée';
      case 'due':
        return 'Due';
      case 'overdue':
        return 'En retard';
      case 'proforma':
        return 'Proforma';
      default:
        return status;
    }
  };

  const documentTitle = invoice.status === 'proforma' ? 'PROFORMA' : 'FACTURE';
  const documentIdentifier = invoice.status === 'proforma' ? `Proforma ${invoice.id}` : `Facture ${invoice.invoiceNumber}`;


  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Button asChild variant="outline" size="icon" className="h-7 w-7">
          <Link href="/invoices">
            <ChevronLeft className="h-4 w-4" />
            <span className="sr-only">Retour</span>
          </Link>
        </Button>
        <h1 className="text-2xl font-bold tracking-tight">{documentIdentifier}</h1>
        {invoice.situation && (
          <Link href={`/projects/${invoice.situation.projectId}`} className="text-sm text-muted-foreground underline">
            Situation n° {invoice.situation.number} de l'affaire {invoice.situation.projectCode}
          </Link>
        )}
        {invoice.quote && (
          <Link href={`/quotes/${invoice.quote.id}`} className="text-sm text-muted-foreground underline">
            {invoice.quote.billingKind === 'acompte' ? `Acompte ${invoice.quote.percent?.toLocaleString('fr-FR')} %` : invoice.quote.billingKind === 'solde' ? 'Solde' : 'Totalité'} du devis {invoice.quote.number}
          </Link>
        )}
        <div className="ml-auto flex items-center gap-2">
          <Button variant="outline" size="sm">
            <Mail className="h-4 w-4 mr-2" />
            Envoyer par email
          </Button>
          {aAnnexeP1(invoice.lineItems) && (<>
            <Button variant="outline" size="sm" asChild title="Annexe P1 seule (les mêmes pages sont jointes au PDF de la facture)">
              <a href={`/api/documents/invoices/${invoice.id}/annexe`} target="_blank" rel="noopener noreferrer"><FileDown className="h-4 w-4 mr-2" />Annexe P1</a>
            </Button>
            <Button variant="outline" size="sm" asChild title="Annexe P1 au format tableur">
              <a href={`/api/documents/invoices/${invoice.id}/annexe?format=xlsx`}><FileSpreadsheet className="h-4 w-4 mr-2" />Annexe (tableur)</a>
            </Button>
          </>)}
          {(invoice.lineItems?.length ?? 0) > 0 && (
            <Button variant="outline" size="sm" asChild title="Récapitulatif par site et suivi du bon de commande, générés à partir de la facture">
              <a href={`/api/documents/invoices/${invoice.id}/pieces?fiche=recap`} target="_blank" rel="noopener noreferrer"><FileDown className="h-4 w-4 mr-2" />Récap. par site</a>
            </Button>
          )}
          {invoice.lineItems?.some(l => l.revision?.indices.length) && (
            <Button variant="outline" size="sm" asChild title="Fiche de révision des prix, générée à partir des révisions de la facture">
              <a href={`/api/documents/invoices/${invoice.id}/pieces?fiche=revision`} target="_blank" rel="noopener noreferrer"><FileDown className="h-4 w-4 mr-2" />Fiche de révision</a>
            </Button>
          )}
          {invoice.status !== 'proforma' && invoice.status !== 'cancelled' && !invoice.cancelledByCreditNoteId && invoice.invoiceNumber && (
            <Button variant="outline" size="sm" onClick={() => setAvoirOuvert(true)}>
              <MinusCircle className="h-4 w-4 mr-2" />
              Annuler par avoir
            </Button>
          )}
          <Button size="sm" onClick={handleOpenPdf}>
            <FileDown className="h-4 w-4 mr-2" />
            PDF
          </Button>
        </div>
      </div>
      {(invoice.piecesJointes?.length ?? 0) > 0 && (
        <div className="max-w-4xl mx-auto mb-4 rounded-md border p-3 text-sm" data-bloc="pieces-jointes">
          <div className="flex flex-wrap items-center gap-2">
            <Paperclip className="h-4 w-4 text-muted-foreground" />
            <span className="font-medium">Pièces jointes</span>
            {invoice.pdfFusionne && (
              <Button variant="outline" size="sm" className="ml-auto h-7" asChild title="Facture suivie des pièces jointes, en un seul PDF">
                <a href={`/api/documents/invoices/${invoice.id}/pieces?fusion=1`} target="_blank" rel="noopener noreferrer"><FileDown className="h-4 w-4 mr-1" />PDF complet ({mo(invoice.pdfFusionne.size)})</a>
              </Button>
            )}
          </div>
          <ul className="mt-1 space-y-0.5">
            {invoice.piecesJointes!.map((p, i) => (
              <li key={p.path}>
                <a href={`/api/documents/invoices/${invoice.id}/pieces?n=${i + 1}`} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">{p.nom}</a>
                <span className="ml-2 text-xs text-muted-foreground">{LIBELLE_ORIGINE[p.origine]}{p.origine === 'engagement' ? ` ${p.source}` : ''} — {mo(p.taille)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="p-8 rounded-lg border bg-card text-card-foreground shadow-sm max-w-4xl mx-auto">
        <header className="flex justify-between items-start pb-8">
          <div>
            {company?.logoUrl ? <img src={company.logoUrl} alt={company.name} className="h-12 w-auto object-contain" /> : <Logo />}
            <p className="text-muted-foreground text-sm mt-4">
              {company?.name}<br />
              {company?.address}<br/>
              {company?.postalCode} {company?.city}
            </p>
          </div>
          <div className="text-right">
            <h1 className="text-2xl font-bold tracking-tight">{documentTitle}</h1>
            <p className="text-muted-foreground">{referenceFacture(invoice)}</p>
            <Badge variant={getBadgeVariant(invoice.status)} className="mt-2 text-xs">
              {translateStatus(invoice.status).toUpperCase()}
            </Badge>
            {invoice.invoiceNumber && (
              <p className="mt-2 text-xs text-muted-foreground" title={invoice.comptabilite ? `Exportée par ${invoice.comptabilite.par}` : undefined}>
                {invoice.comptabilite
                  ? <>Exportée en comptabilité le {new Date(invoice.comptabilite.exporteLe).toLocaleDateString('fr-FR')} (lot {invoice.comptabilite.lotNumero})</>
                  : 'Pas encore exportée en comptabilité'}
                {(invoice.comptabiliteAnnulations?.length ?? 0) > 0 && <><br />{invoice.comptabiliteAnnulations!.length} export(s) annulé(s)</>}
              </p>
            )}
          </div>
        </header>

        <section className="grid grid-cols-2 gap-4 py-8">
          <div>
            <h2 className="font-semibold text-xs mb-1 text-muted-foreground tracking-wider">FACTURÉ À</h2>
            <p className="font-bold text-base">{client?.name}</p>
            <p className="text-muted-foreground text-sm">
                {client?.address}<br/>
                {client?.postalCode} {client?.city}
            </p>
          </div>
          <div className="text-right space-y-1">
            <p><span className="font-semibold text-sm">Date du document :</span> <span className="text-muted-foreground text-sm">{new Date(invoice.date).toLocaleDateString()}</span></p>
            {invoice.status !== 'proforma' && <p><span className="font-semibold text-sm">Date d'échéance :</span> <span className="text-muted-foreground text-sm">{new Date(invoice.dueDate).toLocaleDateString()}</span></p>}
             {invoice.periodStartDate && invoice.periodEndDate && (
               <p><span className="font-semibold text-sm">Période de service :</span> <span className="text-muted-foreground text-sm">{new Date(invoice.periodStartDate).toLocaleDateString()} - {new Date(invoice.periodEndDate).toLocaleDateString()}</span></p>
            )}
          </div>
        </section>

        <section>
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/50">
                <TableHead className="w-[60%]">Description</TableHead>
                <TableHead>Qté</TableHead>
                <TableHead>P.U.</TableHead>
                <TableHead className="text-right">Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {Object.entries(groupedLineItems).map(([activityCode, items]) => (
                <React.Fragment key={activityCode}>
                  <TableRow>
                    <TableCell colSpan={4} className="p-2 bg-muted/30">
                      <h3 className="font-semibold text-sm">Prestations {activityCode}</h3>
                    </TableCell>
                  </TableRow>
                  {items.map((item, index) => (
                    <TableRow key={index}>
                      <TableCell className="font-medium py-3 pl-4">{item.description}</TableCell>
                      <TableCell className="py-3">{item.quantity}</TableCell>
                      <TableCell className="py-3">{item.unitPrice.toFixed(2)} €</TableCell>
                      <TableCell className="text-right py-3">{item.total.toFixed(2)} €</TableCell>
                    </TableRow>
                  ))}
                </React.Fragment>
              ))}
            </TableBody>
            <TableFooter>
                <TableRow>
                    <TableCell colSpan={4}><Separator className="my-2" /></TableCell>
                </TableRow>
              <TableRow>
                <TableCell colSpan={3} className="text-right font-semibold py-2">Sous-total</TableCell>
                <TableCell className="text-right font-medium py-2">{invoice.subtotal.toFixed(2)} €</TableCell>
              </TableRow>
              {invoice.vatBreakdown && invoice.vatBreakdown.length > 0 ? (
                invoice.vatBreakdown.map(v => (
                  <TableRow key={v.rate}>
                    <TableCell colSpan={3} className="text-right font-semibold py-2">TVA {v.rate.toLocaleString('fr-FR')} % (sur {v.base.toFixed(2)} €)</TableCell>
                    <TableCell className="text-right font-medium py-2">{v.amount.toFixed(2)} €</TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  {/* Taux réel de la facture (le libellé « 10 % » était codé en dur). */}
                  <TableCell colSpan={3} className="text-right font-semibold py-2">
                    TVA{typeof invoice.taxRate === 'number' ? ` (${(invoice.taxRate * 100).toLocaleString('fr-FR')} %)` : ''}
                  </TableCell>
                  <TableCell className="text-right font-medium py-2">{invoice.tax.toFixed(2)} €</TableCell>
                </TableRow>
              )}
              <TableRow className="text-lg font-bold">
                <TableCell colSpan={3} className="text-right py-3 text-base">Total</TableCell>
                <TableCell className="text-right text-primary text-xl py-3">{invoice.total.toFixed(2)} €</TableCell>
              </TableRow>
              {invoice.situation && invoice.situation.retention.amount !== 0 && (
                <>
                  <TableRow>
                    <TableCell colSpan={3} className="text-right font-semibold py-2">Retenue de garantie ({invoice.situation.retention.pct} %)</TableCell>
                    <TableCell className="text-right font-medium py-2">-{invoice.situation.retention.amount.toFixed(2)} €</TableCell>
                  </TableRow>
                  <TableRow className="font-bold">
                    <TableCell colSpan={3} className="text-right py-2">Net à payer</TableCell>
                    <TableCell className="text-right py-2">{invoice.situation.netToPay.toFixed(2)} €</TableCell>
                  </TableRow>
                </>
              )}
            </TableFooter>
          </Table>
        </section>

        <footer className="mt-8 pt-8 border-t text-center">
            <p className="text-muted-foreground text-xs">
              Merci de votre confiance !
            </p>
            {invoice.status !== 'proforma' &&
              <p className="text-muted-foreground text-xs mt-1">
                Paiement sous 30 jours. Les retards sont soumis à des frais de 1,5%/mois.
              </p>
            }
        </footer>
      </div>
      <EmissionAvoirs factures={[invoice]} open={avoirOuvert} onOpenChange={setAvoirOuvert} onDone={() => setVersion(v => v + 1)} />
    </div>
  );
}
