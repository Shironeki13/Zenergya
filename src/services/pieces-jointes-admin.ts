import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import { adminBucket, adminDb } from '@/lib/firebase-admin';
import {
    TAILLE_MAX, alertesTaille, mo, nomSur, piecesPourFacture,
    type AnnexeFacture, type ModePiecesJointes, type PieceFigee, type PieceJointe,
} from '@/lib/billing/pieces-jointes';
import { ficheRevision } from '@/lib/billing/fiche-revision';
import { recapSites, type FactureRecap } from '@/lib/billing/recap-sites';
import { legalCommitmentAt } from '@/lib/einvoicing';
import type { ArchivedPdf, Client, Contract, Index, Invoice, RevisionRule } from '@/lib/types';

/**
 * Pièces jointes aux factures : dépôt (PDF, ou image convertie en PDF), figement à l'émission (copie à côté du PDF
 * archivé, empreinte), PDF fusionné si le contrat le demande. Voir lib/billing/pieces-jointes.
 */

const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const TYPES_IMAGE = ['image/png', 'image/jpeg'];
const dossierContrat = (contractId: string) => `contracts/${contractId}/pieces-factures/`;

/** PDF prêt à joindre : le PDF tel quel (vérifié lisible et non chiffré), ou l'image mise en page sur A4. */
export async function versPdf(octets: Uint8Array, type: string): Promise<{ pdf: Uint8Array; pages: number }> {
    if (TYPES_IMAGE.includes(type)) {
        const doc = await PDFDocument.create();
        const image = type === 'image/png' ? await doc.embedPng(octets) : await doc.embedJpg(octets);
        const [l, h] = [595.28, 841.89];
        const paysage = image.width > image.height;
        const page = doc.addPage(paysage ? [h, l] : [l, h]);
        const marge = 24;
        const echelle = Math.min((page.getWidth() - 2 * marge) / image.width, (page.getHeight() - 2 * marge) / image.height, 1);
        const w = image.width * echelle, hh = image.height * echelle;
        page.drawImage(image, { x: (page.getWidth() - w) / 2, y: (page.getHeight() - hh) / 2, width: w, height: hh });
        return { pdf: await doc.save(), pages: 1 };
    }
    if (type !== 'application/pdf') throw new Error('PDF, PNG ou JPEG uniquement.');
    let doc: PDFDocument;
    try { doc = await PDFDocument.load(octets); } catch (e) {
        throw new Error(/encrypt/i.test(String(e)) ? 'PDF protégé par mot de passe : déposez une version non protégée.' : 'PDF illisible.');
    }
    return { pdf: octets, pages: doc.getPageCount() };
}

/** Dépôt d'une pièce pour les factures d'un contrat. Renvoie la pièce et, au-delà de 4 Mo, une alerte. */
export async function deposerPiece(contractId: string, fichier: { nom: string; type: string; octets: Uint8Array }, par: string): Promise<{ piece: PieceJointe; alerte?: string }> {
    if (!fichier.octets.length) throw new Error('Fichier vide.');
    if (fichier.octets.length > 3 * TAILLE_MAX) throw new Error(`Fichier trop volumineux (${mo(fichier.octets.length)}).`);
    const { pdf, pages } = await versPdf(fichier.octets, fichier.type);
    if (pdf.length > TAILLE_MAX) throw new Error(`Pièce de ${mo(pdf.length)} : 10 Mo au plus (Chorus Pro). Compressez le PDF ou scannez en plus basse résolution.`);
    const nom = fichier.nom.replace(/\.(png|jpe?g)$/i, '.pdf');
    const path = `${dossierContrat(contractId)}${Date.now()}-${nomSur(nom).replace(/\.pdf$/i, '')}.pdf`;
    await adminBucket().file(path).save(Buffer.from(pdf), { resumable: false, contentType: 'application/pdf', metadata: { metadata: { deposePar: par } } });
    const piece: PieceJointe = { id: randomUUID(), nom, path, taille: pdf.length, sha256: sha256(pdf), pages, deposeLe: new Date().toISOString(), deposePar: par };
    const [alerte] = alertesTaille([piece], 'separees');
    return { piece, ...(alerte && { alerte }) };
}

/** Contenu d'une pièce déposée pour un contrat (consultation avant émission). */
export async function lirePieceContrat(contractId: string, path: string): Promise<Buffer> {
    if (!path.startsWith(dossierContrat(contractId)) || path.includes('..')) throw new Error('Pièce inconnue.');
    const [b] = await adminBucket().file(path).download();
    return b;
}

type InvoiceDoc = Invoice & { piecesJointes?: PieceFigee[] };

/** Période facturée d'une facture : celle de la facture, sinon celle de ses lignes. */
function periode(inv: Invoice): { debut?: string; fin?: string } {
    const lignes = inv.lineItems ?? [];
    const debut = inv.periodStartDate?.slice(0, 10) ?? lignes.map(l => l.periodStartDate).filter(Boolean).sort()[0];
    const fin = inv.periodEndDate?.slice(0, 10) ?? lignes.map(l => l.periodEndDate).filter(Boolean).sort().at(-1);
    return { debut, fin };
}

const jourIso = (v: unknown) => {
    if (typeof v === 'string') return v.slice(0, 10);
    const d = (v as { toDate?: () => Date })?.toDate?.();
    return d ? d.toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
};

/** Client et société émettrice d'une facture (en-tête des annexes générées). */
async function entete(inv: Invoice, contrat: Contract | null) {
    const { getCompany, resolveIssuingCompany } = await import('./firestore-admin');
    const client = inv.clientId ? ((await adminDb.collection('clients').doc(inv.clientId).get()).data() as Client | undefined) ?? null : null;
    const societe = (inv.companyId && await getCompany(inv.companyId)) || await resolveIssuingCompany(contrat, client).catch(() => null);
    return { client, societe };
}

const versRecap = (id: string, f: Invoice): FactureRecap => ({ id, numero: f.invoiceNumber ?? f.proformaNumber ?? 'aperçu', date: jourIso(f.date), lignes: f.lineItems ?? [], ...(f.taxRate !== undefined && { taxRate: f.taxRate }) });

/**
 * Récapitulatif par site d'une facture (PDF) : forfaits annuels (prestations), période, révision, HT/TTC ; suivi du
 * bon de commande (engagement en vigueur à la date de la facture) avec les autres factures émises du contrat.
 */
export async function recapSitesPdf(inv: Invoice & { id: string }, contrat: (Contract & { id: string }) | null): Promise<Uint8Array | null> {
    const lignes = (inv.lineItems ?? []).filter(l => l.total || l.baseAmount);
    if (!lignes.length) return null;
    const ids = <T,>(xs: (T | undefined)[]) => [...new Set(xs.filter((x): x is T => !!x))];
    const lire = async (col: string, xs: string[]) => xs.length ? (await adminDb.getAll(...xs.map(x => adminDb.collection(col).doc(x)))).filter(d => d.exists) : [];
    const [services, sites] = await Promise.all([lire('services', ids(lignes.map(l => l.serviceId))), lire('sites', ids(lignes.map(l => l.siteId)))]);
    const annuels = Object.fromEntries(services.filter(d => typeof d.get('price') === 'number').map(d => [d.id, d.get('price') as number]));
    const nomsSites = Object.fromEntries(sites.map(d => [d.id, { nom: d.get('name') as string, ...((d.get('siteNumber') || d.get('code')) && { numero: (d.get('siteNumber') || d.get('code')) as string }) }]));
    const date = jourIso(inv.date);
    const ej = legalCommitmentAt(contrat?.chorus?.legalCommitments, date);
    let autres: FactureRecap[] = [];
    if (ej && contrat) {
        const q = await adminDb.collection('invoices').where('contractId', '==', contrat.id).get();
        autres = q.docs.map(d => ({ ...(d.data() as Invoice), id: d.id }))
            .filter(f => f.id !== inv.id && f.invoiceNumber && f.status !== 'proforma' && f.status !== 'cancelled' && !f.cancelledByCreditNoteId)
            .map(f => versRecap(f.id, f));
    }
    const recap = recapSites(versRecap(inv.id, inv), { annuels, sites: nomsSites, ...(ej && { engagement: { numero: ej.number, debut: ej.startDate, ...(ej.endDate && { fin: ej.endDate }) } }), autres });
    const { client, societe } = await entete(inv, contrat);
    const { debut, fin } = periode(inv);
    const siret = (client as { siret?: string } | null)?.siret;
    const marche = contrat?.chorus?.marketNumber || (client as { marketNumber?: string } | null)?.marketNumber;
    const { renderRecapSitesPdf } = await import('@/lib/pdf/recap-sites');
    return renderRecapSitesPdf({
        societe: societe?.name ?? '', client: inv.clientName || client?.name || '', ...(siret && { siretClient: siret }), ...(marche && { marche }),
        ...(contrat?.contractNumber && { contrat: contrat.contractNumber }), facture: inv.invoiceNumber ?? inv.proformaNumber ?? 'aperçu', date, debut, fin, recap,
    });
}

/** Fiche de révision des prix d'une facture (PDF) ; null si aucune ligne n'est révisée. */
export async function ficheRevisionPdf(inv: Invoice, contrat: Contract | null): Promise<Uint8Array | null> {
    if (!(inv.lineItems ?? []).some(l => l.revision?.indices.length)) return null;
    const [regles, indices] = await Promise.all([
        adminDb.collection('revisionRules').get().then(q => q.docs.map(d => ({ ...d.data(), id: d.id }) as RevisionRule)),
        adminDb.collection('indices').get().then(q => q.docs.map(d => ({ ...d.data(), id: d.id }) as Index)),
    ]);
    const sections = ficheRevision(inv.lineItems, regles, indices);
    if (!sections.length) return null;
    const { client, societe } = await entete(inv, contrat);
    const { debut, fin } = periode(inv);
    const { renderFicheRevisionPdf } = await import('@/lib/pdf/fiche-revision');
    return renderFicheRevisionPdf({
        societe: societe?.name ?? '', client: inv.clientName || client?.name || '', ...(contrat?.contractNumber && { contrat: contrat.contractNumber }),
        facture: inv.invoiceNumber ?? inv.proformaNumber ?? 'aperçu', date: jourIso(inv.date), debut, fin, sections,
    });
}

/** Annexes générées d'une facture, selon le contrat. */
async function annexesGenerees(inv: Invoice & { id: string }, contrat: Contract & { id: string }): Promise<{ nom: string; source: string; octets: Uint8Array }[]> {
    const out: { nom: string; source: string; octets: Uint8Array }[] = [];
    // Ordre des pièces attendu (Marseille) : récapitulatif par site, puis fiche de révision.
    if (contrat.annexesGenerees?.recapSites) {
        const recap = await recapSitesPdf(inv, contrat);
        if (recap) out.push({ nom: 'Récapitulatif par site.pdf', source: 'recap-sites', octets: recap });
    }
    if (contrat.annexesGenerees?.revision) {
        const fiche = await ficheRevisionPdf(inv, contrat);
        if (fiche) out.push({ nom: 'Fiche de révision.pdf', source: 'revision', octets: fiche });
    }
    return out;
}

/**
 * Fige les pièces jointes d'une facture émise (une fois) : sélection selon le contrat, copie à côté du PDF archivé,
 * empreinte vérifiée ; pièces ponctuelles marquées utilisées ; PDF fusionné si le contrat le demande.
 */
export async function joindrePieces(invoiceId: string): Promise<PieceFigee[]> {
    const ref = adminDb.collection('invoices').doc(invoiceId);
    const snap = await ref.get();
    if (!snap.exists) return [];
    const inv = { ...(snap.data() as InvoiceDoc), id: snap.id };
    if (inv.status === 'proforma' || !inv.invoiceNumber || inv.piecesJointes || !inv.pdf?.path || !inv.contractId) return inv.piecesJointes ?? [];
    const kSnap = await adminDb.collection('contracts').doc(inv.contractId).get();
    const contrat = kSnap.data() as Contract | undefined;
    if (!contrat) return [];
    const { debut, fin } = periode(inv);
    const retenues = piecesPourFacture(contrat, { date: jourIso(inv.date), debut, fin, siteId: inv.siteId });
    const bucket = adminBucket();
    const base = inv.pdf.path.replace(/\.pdf$/i, '');
    const figees: PieceFigee[] = [];
    const contenus: Uint8Array[] = [];
    // Annexes générées d'abord (après la facture), puis bon de commande et annexes déposées.
    for (const g of await annexesGenerees(inv, { ...contrat, id: inv.contractId })) {
        const path = `${base}_PJ${figees.length + 1}_${nomSur(g.nom)}`;
        await bucket.file(path).save(Buffer.from(g.octets), { resumable: false, contentType: 'application/pdf', preconditionOpts: { ifGenerationMatch: 0 } })
            .catch((e: { code?: number }) => { if (e?.code !== 412) throw e; });
        const [ecrit] = await bucket.file(path).download();
        figees.push({ nom: g.nom, path, taille: ecrit.length, sha256: sha256(ecrit), origine: 'generee', source: g.source, pages: (await PDFDocument.load(ecrit)).getPageCount() });
        contenus.push(ecrit);
    }
    for (const r of retenues) {
        const [octets] = await bucket.file(r.piece.path).download();
        if (sha256(octets) !== r.piece.sha256) throw new Error(`Pièce « ${r.piece.nom} » modifiée depuis son dépôt.`);
        const path = `${base}_PJ${figees.length + 1}_${nomSur(r.piece.nom)}`;
        await bucket.file(path).save(octets, { resumable: false, contentType: 'application/pdf', preconditionOpts: { ifGenerationMatch: 0 } })
            .catch((e: { code?: number }) => { if (e?.code !== 412) throw e; });
        figees.push({ nom: r.piece.nom, path, taille: octets.length, sha256: r.piece.sha256, origine: r.origine, source: r.source, ...(r.piece.pages && { pages: r.piece.pages }) });
        contenus.push(octets);
    }

    let pdfFusionne: ArchivedPdf | undefined;
    if ((contrat.modePiecesJointes ?? 'separees') === 'fusionnees' && contenus.length) {
        const [facture] = await bucket.file(inv.pdf.path).download();
        const fusion = await fusionner([facture, ...contenus]);
        const path = `${base}_complet.pdf`;
        await bucket.file(path).save(Buffer.from(fusion), { resumable: false, contentType: 'application/pdf', preconditionOpts: { ifGenerationMatch: 0 } })
            .catch((e: { code?: number }) => { if (e?.code !== 412) throw e; });
        pdfFusionne = { path, sha256: sha256(fusion), size: fusion.length, generatedAt: new Date().toISOString() };
    }

    await adminDb.runTransaction(async tx => {
        const [i2, k2] = await Promise.all([tx.get(ref), tx.get(kSnap.ref)]);
        if ((i2.data() as InvoiceDoc).piecesJointes) return;
        tx.update(ref, { piecesJointes: figees, ...(pdfFusionne && { pdfFusionne }) });
        const ponctuelles = new Set(retenues.filter(r => r.origine === 'ponctuelle').map(r => r.source));
        if (ponctuelles.size) {
            const annexes = ((k2.data() as Contract).annexesFacture ?? []).map(a => (ponctuelles.has(a.id) && !a.utiliseePar
                ? { ...a, utiliseePar: { factureId: inv.id, numero: inv.invoiceNumber!, le: new Date().toISOString() } } : a));
            tx.update(k2.ref, { annexesFacture: annexes });
        }
    });
    return figees;
}

export async function joindrePiecesSafely(invoiceId: string): Promise<void> {
    try { await joindrePieces(invoiceId); } catch (e) { console.error(`Pièces jointes de la facture ${invoiceId} :`, e); }
}

/** Fusion de PDF, dans l'ordre. */
export async function fusionner(pdfs: Uint8Array[]): Promise<Uint8Array> {
    const out = await PDFDocument.create();
    for (const b of pdfs) {
        const doc = await PDFDocument.load(b, { ignoreEncryption: true });
        for (const p of await out.copyPages(doc, doc.getPageIndices())) out.addPage(p);
    }
    return out.save();
}

/** Pièce figée d'une facture (n° à partir de 0), ou son PDF fusionné. */
export async function lirePieceFacture(invoiceId: string, n: number | 'fusion'): Promise<{ buffer: Buffer; filename: string }> {
    const d = await adminDb.collection('invoices').doc(invoiceId).get();
    const inv = d.data() as InvoiceDoc | undefined;
    if (!inv) throw new Error('Facture introuvable.');
    if (n === 'fusion') {
        if (!inv.pdfFusionne) throw new Error('Pas de PDF fusionné pour cette facture.');
        const [b] = await adminBucket().file(inv.pdfFusionne.path).download();
        if (sha256(b) !== inv.pdfFusionne.sha256) throw new Error('Empreinte du PDF fusionné invalide.');
        return { buffer: b, filename: `${inv.invoiceNumber}_complet.pdf` };
    }
    const p = inv.piecesJointes?.[n];
    if (!p) throw new Error('Pièce jointe introuvable.');
    const [b] = await adminBucket().file(p.path).download();
    if (sha256(b) !== p.sha256) throw new Error('Empreinte de la pièce invalide.');
    return { buffer: b, filename: `${inv.invoiceNumber}_PJ${n + 1}_${nomSur(p.nom)}` };
}

/** Annexe générée d'une facture ou d'un proforma, à la demande (consultation, non archivée). */
export async function annexeGenereeFacture(invoiceId: string, type: 'revision' | 'recap'): Promise<{ buffer: Buffer; filename: string }> {
    const d = await adminDb.collection('invoices').doc(invoiceId).get();
    if (!d.exists) throw new Error('Facture introuvable.');
    const inv = { ...(d.data() as Invoice), id: d.id };
    const k = inv.contractId ? await adminDb.collection('contracts').doc(inv.contractId).get() : null;
    const contrat = k?.exists ? { ...(k.data() as Contract), id: k.id } : null;
    const pdf = type === 'revision' ? await ficheRevisionPdf(inv, contrat) : await recapSitesPdf(inv, contrat);
    if (!pdf) throw new Error(type === 'revision' ? 'Pas de révision sur cette facture.' : 'Pas de ligne à récapituler sur cette facture.');
    return { buffer: Buffer.from(pdf), filename: `${inv.invoiceNumber ?? inv.proformaNumber ?? invoiceId}_${type === 'revision' ? 'fiche_revision' : 'recapitulatif_sites'}.pdf` };
}

export type PiecesApercu = { pieces: { nom: string; taille: number; origine: PieceFigee['origine']; detail: string; site?: string }[]; mode: ModePiecesJointes; alertes: string[] };

/** Pièces qui seraient jointes à une facture du contrat (aperçu avant émission). */
export function piecesApercu(contrat: Contract, f: { date: string; debut?: string; fin?: string; siteId?: string; site?: string }): PiecesApercu {
    const mode = contrat.modePiecesJointes ?? 'separees';
    const retenues = piecesPourFacture(contrat, f);
    const fr = (d?: string) => (d ? d.split('-').reverse().join('/') : '');
    const generees = [
        ...(contrat.annexesGenerees?.recapSites ? [{ nom: 'Récapitulatif par site', taille: 0, origine: 'generee' as const, detail: 'généré à l\'émission' }] : []),
        ...(contrat.annexesGenerees?.revision ? [{ nom: 'Fiche de révision', taille: 0, origine: 'generee' as const, detail: 'générée à l\'émission si une ligne est révisée' }] : []),
    ];
    const pieces = retenues.map(r => {
        const a = r.piece as AnnexeFacture;
        const detail = r.origine === 'engagement' ? `engagement ${r.source}` : a.mode === 'periode' ? `du ${fr(a.du) || '…'} au ${fr(a.au) || '…'}` : a.mode === 'prochaine' ? 'cette facture seulement' : 'toutes les factures';
        return { nom: r.piece.nom, taille: r.piece.taille, origine: r.origine, detail, ...(r.origine !== 'engagement' && a.siteId && f.site && { site: f.site }) };
    });
    return { pieces: [...generees, ...pieces], mode, alertes: alertesTaille(pieces, mode, 150 * 1024) };
}
