/** @jsxRuntime classic */
/** @jsx h */
/** @jsxFrag Fragment */
import { Document, Page, View, Text, StyleSheet, renderToBuffer } from '@react-pdf/renderer';
import type { LigneRecap, RecapSites } from '@/lib/billing/recap-sites';
import { formatDate, formatEur, pdfTexte } from './accounting-document';

/** Récapitulatif par site, annexe générée d'une facture (même React d'exécution que le modèle de facture). */
// eslint-disable-next-line no-eval
const runtimeRequire: NodeRequire = eval('require');
const RuntimeReact = runtimeRequire('react') as typeof import('react');
const h = RuntimeReact.createElement;
const Fragment = RuntimeReact.Fragment;

export type RecapSitesData = {
    societe: string;
    client: string;
    siretClient?: string;
    contrat?: string;
    marche?: string;
    facture: string;
    date: string;
    debut?: string;
    fin?: string;
    recap: RecapSites;
};

const C = { nuit: '#0f2747', bleu: '#1d4ed8', ardoise: '#64748b', trait: '#e2e8f0', fond: '#f1f5f9', vert: '#ecfdf5', texte: '#0f172a' };
const s = StyleSheet.create({
    page: { padding: 24, paddingBottom: 36, fontSize: 7, fontFamily: 'Helvetica', color: C.texte },
    bandeau: { backgroundColor: C.nuit, color: '#ffffff', padding: 10, borderRadius: 4, marginBottom: 10, flexDirection: 'row', justifyContent: 'space-between' },
    pastille: { fontSize: 7, color: '#93c5fd', fontFamily: 'Helvetica-Bold', letterSpacing: 0.5 },
    titre: { fontSize: 13, fontFamily: 'Helvetica-Bold', marginTop: 3 },
    sous: { fontSize: 7.5, color: '#cbd5e1', marginTop: 2 },
    refs: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8, fontSize: 8 },
    ref: { marginRight: 18, marginBottom: 2 },
    fort: { fontFamily: 'Helvetica-Bold' },
    th: { flexDirection: 'row', backgroundColor: C.nuit, color: '#ffffff', fontFamily: 'Helvetica-Bold', fontSize: 6.5, paddingVertical: 4, alignItems: 'flex-end' },
    tr: { flexDirection: 'row', paddingVertical: 3, borderBottomWidth: 0.5, borderBottomColor: C.trait },
    total: { flexDirection: 'row', paddingVertical: 4, fontFamily: 'Helvetica-Bold', backgroundColor: C.fond },
    cell: { paddingHorizontal: 3 },
    note: { color: C.ardoise, fontSize: 6.5, marginTop: 6 },
    pied: { position: 'absolute', bottom: 14, left: 24, right: 24, fontSize: 6.5, color: C.ardoise, flexDirection: 'row', justifyContent: 'space-between' },
});
const coef = (v: number) => v.toLocaleString('fr-FR', { maximumFractionDigits: 6 });

type Col = { titre: string; largeur: number; droite?: boolean; valeur: (l: LigneRecap) => string; total?: string; fond?: string };

export function RecapSitesPdf({ data }: { data: RecapSitesData }) {
    const { recap } = data;
    const e = recap.engagement;
    const coefs = [...new Set(recap.lignes.map(l => l.coefficient).filter(c => c !== undefined))];
    const parLigne = !e && recap.lignes.some(l => l.engagement);
    const avecCommande = recap.lignes.some(l => l.engagement?.commande) && (parLigne || !e?.commande);
    const avecIb = recap.lignes.some(l => l.engagement?.ib) && (parLigne || !e?.ib);
    const cols: Col[] = [
        { titre: 'N° site', largeur: 6, valeur: l => l.numeroSite ?? '' },
        ...(parLigne ? [{ titre: 'N° engagement', largeur: 6, valeur: (l: LigneRecap) => l.engagement?.numero ?? '' }] : []),
        ...(avecCommande ? [{ titre: 'N° commande', largeur: 6, valeur: (l: LigneRecap) => l.engagement?.commande ?? '' }] : []),
        ...(avecIb ? [{ titre: 'Fonction (IB)', largeur: 5, valeur: (l: LigneRecap) => l.engagement?.ib ?? '' }] : []),
        { titre: 'Site', largeur: 15, valeur: l => l.site },
        { titre: 'Activité', largeur: 5, valeur: l => l.activite },
        { titre: 'Forfait annuel HT (base)', largeur: 8, droite: true, valeur: l => `${formatEur(l.annuelBase)}${l.annuelEstime ? '*' : ''}`, total: formatEur(recap.totaux.annuelBase) },
        { titre: 'Période au prix de base HT', largeur: 8, droite: true, valeur: l => formatEur(l.periodeBase), total: formatEur(recap.totaux.periodeBase) },
        { titre: `Forfait annuel révisé HT${coefs.length === 1 ? ` (coef. ${coef(coefs[0]!)})` : ''}`, largeur: 8.5, droite: true, valeur: l => `${formatEur(l.annuelRevise)}${coefs.length > 1 && l.coefficient ? ` (${coef(l.coefficient)})` : ''}`, total: formatEur(recap.totaux.annuelRevise) },
        { titre: 'Impact de la révision (période)', largeur: 7, droite: true, valeur: l => formatEur(l.impact), total: formatEur(recap.totaux.impact), fond: C.vert },
        { titre: 'Total révisé HT (période)', largeur: 8, droite: true, valeur: l => formatEur(l.periodeHT), total: formatEur(recap.totaux.periodeHT) },
        { titre: 'Total révisé TTC (période)', largeur: 8, droite: true, valeur: l => `${formatEur(l.periodeTTC)}`, total: formatEur(recap.totaux.periodeTTC) },
    ];
    if (e || parLigne) {
        cols.push({ titre: `Total révisé HT sur le bon de commande${e ? ` (${coef(e.mois)} mois)` : ''}`, largeur: 8.5, droite: true, valeur: l => formatEur(l.engagementHT ?? 0), total: formatEur(recap.totaux.engagementHT ?? 0) });
        // Au-delà de 4 factures (facturation mensuelle) : les précédentes en une colonne « déjà facturé ».
        const precedentes = recap.factures.length > 4 ? recap.factures.slice(0, -1) : [];
        if (precedentes.length) {
            const somme = (m?: Record<string, number>) => precedentes.reduce((a, f) => a + (m?.[f.id] ?? 0), 0);
            cols.push({ titre: `TTC déjà facturé (${precedentes.length} factures)`, largeur: 7.5, droite: true, valeur: l => formatEur(somme(l.factureTTC)), total: formatEur(somme(recap.totaux.factureTTC)) });
        }
        for (const f of recap.factures.slice(precedentes.length)) {
            cols.push({ titre: `TTC facture ${f.numero}`, largeur: 7, droite: true, valeur: l => (l.factureTTC?.[f.id] ? formatEur(l.factureTTC[f.id]) : ''), total: formatEur(recap.totaux.factureTTC?.[f.id] ?? 0) });
        }
        cols.push({ titre: 'Montant TTC du bon de commande', largeur: 8, droite: true, valeur: l => formatEur(l.engagementTTC ?? 0), total: formatEur(recap.totaux.engagementTTC ?? 0) });
        cols.push({ titre: 'Reste à facturer TTC', largeur: 7, droite: true, valeur: l => formatEur(l.resteTTC ?? 0), total: formatEur(recap.totaux.resteTTC ?? 0) });
    }
    const total = cols.reduce((a, c) => a + c.largeur, 0);
    const w = (c: Col) => ({ width: `${(c.largeur / total) * 100}%`, ...(c.droite && { textAlign: 'right' as const }) });

    return (
        <Document title={`Récapitulatif par site ${data.facture}`} author={data.societe}>
            <Page size="A4" orientation="landscape" style={s.page}>
                <View style={s.bandeau} fixed>
                    <View>
                        <Text style={s.pastille}>ANNEXE · RÉCAPITULATIF PAR SITE</Text>
                        <Text style={s.titre}>{pdfTexte(`Facture n° ${data.facture}`)}</Text>
                        <Text style={s.sous}>{pdfTexte(`du ${formatDate(data.date)}${data.debut && data.fin ? `  ·  période du ${formatDate(data.debut)} au ${formatDate(data.fin)}` : ''}`)}</Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                        <Text style={{ fontFamily: 'Helvetica-Bold', fontSize: 9 }}>{pdfTexte(data.societe)}</Text>
                        <Text style={s.sous}>{pdfTexte(`pour ${data.client}`)}</Text>
                    </View>
                </View>
                <View style={s.refs}>
                    {data.siretClient && <Text style={s.ref}>{pdfTexte(`SIRET : `)}<Text style={s.fort}>{data.siretClient}</Text></Text>}
                    {data.marche && <Text style={s.ref}>{pdfTexte('Marché : ')}<Text style={s.fort}>{pdfTexte(data.marche)}</Text></Text>}
                    {data.contrat && <Text style={s.ref}>{pdfTexte('Contrat : ')}<Text style={s.fort}>{pdfTexte(data.contrat)}</Text></Text>}
                    {e && <Text style={s.ref}>{pdfTexte('Bon de commande (engagement) : ')}<Text style={s.fort}>{pdfTexte(`${e.numero}${e.commande ? `, commande ${e.commande}` : ''}${e.ib ? `, IB ${e.ib}` : ''}, du ${formatDate(e.debut)}${e.fin ? ` au ${formatDate(e.fin)}` : ''}`)}</Text></Text>}
                    {parLigne && <Text style={s.ref}>{pdfTexte('Bons de commande : par site (colonnes).')}</Text>}
                </View>

                <View style={s.th} fixed>
                    {cols.map(c => <Text key={c.titre} style={[s.cell, w(c)]}>{pdfTexte(c.titre)}</Text>)}
                </View>
                {recap.lignes.map(l => (
                    <View key={`${l.siteId}|${l.activite}`} style={s.tr} wrap={false}>
                        {cols.map(c => <Text key={c.titre} style={[s.cell, w(c), ...(c.fond ? [{ backgroundColor: c.fond }] : [])]}>{pdfTexte(c.valeur(l))}</Text>)}
                    </View>
                ))}
                <View style={s.total} wrap={false}>
                    {cols.map((c, i) => <Text key={c.titre} style={[s.cell, w(c)]}>{i === 0 ? `Total (${recap.lignes.length})` : c.total ?? ''}</Text>)}
                </View>

                {recap.lignes.some(l => l.annuelEstime) && <Text style={s.note}>{pdfTexte('* Forfait annuel estimé à partir de la période facturée (prestation sans prix annuel connu).')}</Text>}
                <Text style={s.note}>{pdfTexte(`Forfait annuel révisé = forfait annuel de base × coefficient de révision. TTC au taux de TVA de chaque ligne.${e || parLigne ? ' Montant du bon de commande = forfait annuel révisé × nombre de mois du bon de commande / 12 ; factures de la période du bon de commande émises à ce jour.' : ''}`)}</Text>
                <View style={s.pied} fixed>
                    <Text>{pdfTexte(data.societe)}</Text>
                    <Text render={({ pageNumber, totalPages }) => `${data.facture} · Récapitulatif par site · Page ${pageNumber}/${totalPages}`} />
                </View>
            </Page>
        </Document>
    );
}

export function renderRecapSitesPdf(data: RecapSitesData): Promise<Buffer> {
    return renderToBuffer(h(RecapSitesPdf, { data }) as any);
}
