/** @jsxRuntime classic */
/** @jsx h */
/** @jsxFrag Fragment */
import { Document, Page, View, Text, StyleSheet, renderToBuffer } from '@react-pdf/renderer';
import { calculEnClair, type SectionFiche } from '@/lib/billing/fiche-revision';
import { formatDate, formatEur, pdfTexte } from './accounting-document';

/** Fiche de révision des prix, annexe générée d'une facture (même React d'exécution que le modèle de facture). */
// eslint-disable-next-line no-eval
const runtimeRequire: NodeRequire = eval('require');
const RuntimeReact = runtimeRequire('react') as typeof import('react');
const h = RuntimeReact.createElement;
const Fragment = RuntimeReact.Fragment;

export type FicheRevisionData = {
    societe: string;
    client: string;
    contrat?: string;
    facture: string;
    date: string;
    debut?: string;
    fin?: string;
    sections: SectionFiche[];
};

const C = { nuit: '#0f2747', bleu: '#1d4ed8', ardoise: '#64748b', trait: '#e2e8f0', fond: '#f1f5f9', texte: '#0f172a' };
const s = StyleSheet.create({
    page: { padding: 32, paddingBottom: 44, fontSize: 8.5, fontFamily: 'Helvetica', color: C.texte },
    bandeau: { backgroundColor: C.nuit, color: '#ffffff', padding: 12, borderRadius: 4, marginBottom: 12, flexDirection: 'row', justifyContent: 'space-between' },
    pastille: { fontSize: 7, color: '#93c5fd', fontFamily: 'Helvetica-Bold', letterSpacing: 0.5 },
    titre: { fontSize: 15, fontFamily: 'Helvetica-Bold', marginTop: 3 },
    sous: { fontSize: 7.5, color: '#cbd5e1', marginTop: 3 },
    section: { marginBottom: 14 },
    h2: { fontSize: 10.5, fontFamily: 'Helvetica-Bold', color: C.bleu, marginBottom: 4 },
    texte: { marginBottom: 2 },
    attenue: { color: C.ardoise },
    cadre: { backgroundColor: C.fond, borderRadius: 3, padding: 7, marginVertical: 5 },
    fort: { fontFamily: 'Helvetica-Bold' },
    th: { flexDirection: 'row', backgroundColor: C.nuit, color: '#ffffff', fontFamily: 'Helvetica-Bold', fontSize: 7.5, paddingVertical: 4, paddingHorizontal: 5 },
    tr: { flexDirection: 'row', paddingVertical: 3, paddingHorizontal: 5, borderBottomWidth: 0.5, borderBottomColor: C.trait },
    total: { flexDirection: 'row', paddingVertical: 4, paddingHorizontal: 5, fontFamily: 'Helvetica-Bold', backgroundColor: C.fond },
    pied: { position: 'absolute', bottom: 18, left: 32, right: 32, fontSize: 7, color: C.ardoise, flexDirection: 'row', justifyContent: 'space-between' },
});
const nb = (v: number, d = 6) => v.toLocaleString('fr-FR', { maximumFractionDigits: d }).replace(/[  ]/g, ' ');
const mois = (m: string) => `${m.slice(5, 7)}/${m.slice(0, 4)}`;
const droite = { textAlign: 'right' as const };

function Section({ x }: { x: SectionFiche }) {
    const totBase = x.lignes.reduce((a, l) => a + l.base, 0), totRev = x.lignes.reduce((a, l) => a + l.revise, 0);
    const cols = { lib: '38%', per: '24%', base: '13%', rev: '13%', imp: '12%' };
    return (
        <View style={s.section}>
            <Text style={s.h2}>{pdfTexte(`Révision au ${formatDate(x.date)} — ${x.nomRegle ?? x.regle}`)}</Text>
            {x.formule && <Text style={s.texte}>{pdfTexte(x.formule)}</Text>}
            {x.choixIndices && <Text style={[s.texte, s.attenue]}>{pdfTexte(x.choixIndices)}</Text>}

            <View style={{ marginTop: 5 }}>
                <View style={s.th}>
                    <Text style={{ width: '28%' }}>Indice</Text>
                    <Text style={{ width: '10%', ...droite }}>Poids</Text>
                    <Text style={{ width: '22%', ...droite }}>Valeur de base (mois)</Text>
                    <Text style={{ width: '25%', ...droite }}>Valeur retenue (mois)</Text>
                    <Text style={{ width: '15%', ...droite }}>Rapport</Text>
                </View>
                {x.termes.map(t => (
                    <View key={t.code} style={s.tr} wrap={false}>
                        <Text style={{ width: '28%', paddingRight: 8 }}>{pdfTexte(`${t.code}${t.libelle ? ` — ${t.libelle}` : ''}`)}</Text>
                        <Text style={{ width: '10%', ...droite }}>{Number.isFinite(t.poids) ? nb(t.poids) : '—'}</Text>
                        <Text style={{ width: '22%', ...droite }}>{`${nb(t.base)} (${mois(t.moisBase)})`}</Text>
                        <Text style={{ width: '25%', ...droite }}>{`${nb(t.courant)} (${t.moisCourants.length > 1 ? `moy. ${mois(t.moisCourants[0])} à ${mois(t.moisCourants.at(-1)!)}` : mois(t.moisCourants[0])})`}</Text>
                        <Text style={{ width: '15%', ...droite }}>{nb(t.rapport)}</Text>
                    </View>
                ))}
            </View>

            <View style={s.cadre} wrap={false}>
                <Text>{pdfTexte(`Coefficient = ${calculEnClair(x)}`)}</Text>
                <Text style={[s.fort, { marginTop: 2 }]}>{pdfTexte(`Coefficient appliqué : ${nb(x.coefficient)}${x.arrondi ? ` (arrondi à ${x.arrondi})` : ''}`)}</Text>
            </View>

            <View style={s.th}>
                <Text style={{ width: cols.lib }}>Ligne de la facture</Text>
                <Text style={{ width: cols.per }}>Période</Text>
                <Text style={{ width: cols.base, ...droite }}>Prix de base HT</Text>
                <Text style={{ width: cols.rev, ...droite }}>Prix révisé HT</Text>
                <Text style={{ width: cols.imp, ...droite }}>Impact</Text>
            </View>
            {x.lignes.map((l, i) => (
                <View key={i} style={s.tr} wrap={false}>
                    <Text style={{ width: cols.lib, paddingRight: 8 }}>{pdfTexte(`${l.libelle}${l.site ? ` — ${l.site}` : ''}`)}</Text>
                    <Text style={{ width: cols.per }}>{l.debut && l.fin ? `${formatDate(l.debut)} – ${formatDate(l.fin)}` : ''}</Text>
                    <Text style={{ width: cols.base, ...droite }}>{formatEur(l.base)}</Text>
                    <Text style={{ width: cols.rev, ...droite }}>{formatEur(l.revise)}</Text>
                    <Text style={{ width: cols.imp, ...droite }}>{formatEur(l.revise - l.base)}</Text>
                </View>
            ))}
            {x.lignes.length > 1 && (
                <View style={s.total} wrap={false}>
                    <Text style={{ width: `${38 + 24}%` }}>Total</Text>
                    <Text style={{ width: cols.base, ...droite }}>{formatEur(totBase)}</Text>
                    <Text style={{ width: cols.rev, ...droite }}>{formatEur(totRev)}</Text>
                    <Text style={{ width: cols.imp, ...droite }}>{formatEur(totRev - totBase)}</Text>
                </View>
            )}
        </View>
    );
}

export function FicheRevisionPdf({ data }: { data: FicheRevisionData }) {
    return (
        <Document title={`Fiche de révision ${data.facture}`} author={data.societe}>
            <Page size="A4" style={s.page}>
                <View style={s.bandeau} fixed>
                    <View>
                        <Text style={s.pastille}>ANNEXE · FICHE DE RÉVISION DES PRIX</Text>
                        <Text style={s.titre}>{pdfTexte(`Facture n° ${data.facture}`)}</Text>
                        <Text style={s.sous}>{pdfTexte(`du ${formatDate(data.date)}${data.debut && data.fin ? `  ·  période du ${formatDate(data.debut)} au ${formatDate(data.fin)}` : ''}`)}</Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                        <Text style={{ fontFamily: 'Helvetica-Bold', fontSize: 9 }}>{pdfTexte(data.societe)}</Text>
                        <Text style={s.sous}>{pdfTexte(`pour ${data.client}`)}</Text>
                        {data.contrat && <Text style={s.sous}>{pdfTexte(`Contrat ${data.contrat}`)}</Text>}
                    </View>
                </View>
                {data.sections.map((x, i) => <Section key={i} x={x} />)}
                <Text style={[s.attenue, { fontSize: 7.5 }]}>
                    {pdfTexte('Valeurs d\'indices telles que retenues à l\'émission de la facture. Prix révisé = prix de base × coefficient.')}
                </Text>
                <View style={s.pied} fixed>
                    <Text>{pdfTexte(data.societe)}</Text>
                    <Text render={({ pageNumber, totalPages }) => `${data.facture} · Fiche de révision · Page ${pageNumber}/${totalPages}`} />
                </View>
            </Page>
        </Document>
    );
}

export function renderFicheRevisionPdf(data: FicheRevisionData): Promise<Buffer> {
    return renderToBuffer(h(FicheRevisionPdf, { data }) as any);
}
