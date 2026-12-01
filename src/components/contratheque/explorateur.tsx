'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Building2, ChevronDown, ChevronRight, ExternalLink, FileText, FolderOpen, Loader2, MapPin, Paperclip, Plus, Search, Trash2, Users } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useConfirm } from '@/components/confirm-provider';
import { PieceJustificative, deposerPiece, pieceValide } from '@/components/contracts/events/piece-justificative';
import { useData } from '@/context/data-context';
import { useToast } from '@/hooks/use-toast';
import { ajouterAnnexeAction, documentsContratAction, retirerAnnexeAction } from '@/lib/contrats/contratheque-actions';
import { CATEGORIES, LIBELLE_ETAT, arborescence, jour, etatContrat, type Categorie, type DocContratheque, type EtatContrat } from '@/lib/contrats/contratheque';
import type { DocumentsContrat } from '@/services/contratheque-admin';
import { cn } from '@/lib/utils';

/**
 * Contrathèque : société › agence › secteur › clients ; un client ouvre ses contrats (pastille d'état) ; un contrat
 * ouvre la synthèse de ses documents classés par typologie (base marché, avenants, OS, reconductions, résiliations,
 * changements de syndic et de BE, annexes). Les administrateurs ajoutent des documents annexes.
 */

export const TON_ETAT: Record<EtatContrat, { pastille: string; point: string }> = {
    actif: { pastille: 'border-emerald-300 bg-emerald-50 text-emerald-800', point: 'bg-emerald-500' },
    validation: { pastille: 'border-amber-300 bg-amber-50 text-amber-800', point: 'bg-amber-500' },
    termine: { pastille: 'border-slate-300 bg-slate-100 text-slate-700', point: 'bg-slate-400' },
    resilie: { pastille: 'border-red-300 bg-red-50 text-red-800', point: 'bg-red-500' },
};
const TON_CATEGORIE: Record<Categorie, { fond: string; texte: string; point: string }> = {
    base: { fond: 'bg-blue-50', texte: 'text-blue-800', point: 'bg-blue-500' },
    avenant: { fond: 'bg-violet-50', texte: 'text-violet-800', point: 'bg-violet-500' },
    os: { fond: 'bg-cyan-50', texte: 'text-cyan-800', point: 'bg-cyan-500' },
    reconduction: { fond: 'bg-emerald-50', texte: 'text-emerald-800', point: 'bg-emerald-500' },
    resiliation: { fond: 'bg-red-50', texte: 'text-red-800', point: 'bg-red-500' },
    syndic: { fond: 'bg-amber-50', texte: 'text-amber-800', point: 'bg-amber-500' },
    be: { fond: 'bg-orange-50', texte: 'text-orange-800', point: 'bg-orange-500' },
    annexe: { fond: 'bg-slate-100', texte: 'text-slate-700', point: 'bg-slate-500' },
};
const ETAT_DOC: Record<'valide' | 'attente' | 'refuse', { libelle: string; classe: string }> = {
    valide: { libelle: 'Validé', classe: 'border-emerald-300 text-emerald-700' },
    attente: { libelle: 'À valider', classe: 'border-amber-300 text-amber-700' },
    refuse: { libelle: 'Refusé', classe: 'border-red-300 text-red-700' },
};
const CATEGORIES_ANNEXE = ['Plan', 'Inventaire', 'Rapport', 'Courrier', 'Photo', 'Procès-verbal', 'Autre'];
const fr = (d?: string | null) => (d ? d.slice(0, 10).split('-').reverse().join('/') : '');
const jourDe = (d: unknown): string => jour(d) ?? '';

export function PastilleEtat({ etat, className }: { etat: EtatContrat; className?: string }) {
    return <Badge variant="outline" className={cn('whitespace-nowrap font-medium', TON_ETAT[etat].pastille, className)}>{LIBELLE_ETAT[etat]}</Badge>;
}

export function ExplorateurContratheque() {
    const { companies, agencies, sectors, clients, contracts, isAdmin } = useData();
    const aujourdhui = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' });
    const [filtre, setFiltre] = useState('');
    // Branches ouvertes ou fermées à la main ; les autres suivent la règle automatique (deplie).
    const [choix, setChoix] = useState<Map<string, boolean>>(new Map());
    const [clientId, setClientId] = useState<string | null>(null);
    const [contratId, setContratId] = useState<string | null>(null);

    // Lien direct : ?client=…&contrat=…
    useEffect(() => {
        const q = new URLSearchParams(window.location.search);
        const k = q.get('contrat'); const c = q.get('client');
        if (k) { const x = contracts.find(y => y.id === k); if (x) { setClientId(x.clientId); setContratId(k); } } else if (c) setClientId(c);
    }, [contracts]);
    useEffect(() => {
        const q = new URLSearchParams(window.location.search);
        q.delete('client'); q.delete('contrat');
        if (clientId) q.set('client', clientId);
        if (contratId) q.set('contrat', contratId);
        window.history.replaceState(null, '', `${window.location.pathname}${q.toString() ? `?${q}` : ''}`);
    }, [clientId, contratId]);

    const arbre = useMemo(() => arborescence({ companies, agencies, sectors }, clients, contracts, aujourdhui, filtre), [companies, agencies, sectors, clients, contracts, aujourdhui, filtre]);
    const nbClients = arbre.reduce((t, s) => t + s.agences.reduce((u, a) => u + a.secteurs.reduce((v, se) => v + se.clients.length, 0), 0), 0);
    // Dépliée d'office : avec une recherche, peu de clients (30 au plus), ou une branche seule à son niveau.
    const auto = (freres: number) => !!filtre || nbClients <= 30 || freres === 1;
    const deplie = (cle: string, freres: number) => choix.get(cle) ?? auto(freres);
    const basculer = (cle: string, freres: number) => setChoix(m => new Map(m).set(cle, !(m.get(cle) ?? auto(freres))));

    const client = clients.find(c => c.id === clientId) ?? null;
    const contratsDuClient = useMemo(() => contracts.filter(k => k.clientId === clientId)
        .map(k => ({ k, etat: etatContrat(k, aujourdhui) }))
        .sort((a, b) => ['actif', 'validation', 'termine', 'resilie'].indexOf(a.etat) - ['actif', 'validation', 'termine', 'resilie'].indexOf(b.etat) || (a.k.contractNumber ?? '').localeCompare(b.k.contractNumber ?? '')), [contracts, clientId, aujourdhui]);
    const contrat = contracts.find(k => k.id === contratId) ?? null;

    return (
        <div className="grid gap-4 lg:grid-cols-[18rem_18rem_minmax(0,1fr)]">
            {/* Arborescence */}
            <Card className="lg:max-h-[calc(100vh-14rem)] lg:overflow-y-auto">
                <CardHeader className="space-y-2 pb-2">
                    <CardTitle className="flex items-center gap-2 text-sm"><Building2 className="h-4 w-4" />Sociétés, agences, secteurs</CardTitle>
                    <div className="relative">
                        <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
                        <Input value={filtre} onChange={e => setFiltre(e.target.value)} placeholder="Client, secteur, agence…" className="h-9 pl-8" aria-label="Rechercher" />
                    </div>
                    <p className="text-xs text-muted-foreground">{nbClients} client{nbClients > 1 ? 's' : ''}</p>
                </CardHeader>
                <CardContent className="space-y-0.5 text-sm">
                    {arbre.length === 0 && <p className="py-6 text-center text-muted-foreground">Aucun client.</p>}
                    {arbre.map(s => (
                        <div key={s.id}>
                            <Branche libelle={s.nom} ouvert={deplie(`s:${s.id}`, arbre.length)} onClick={() => basculer(`s:${s.id}`, arbre.length)} niveau={0} icone={<Building2 className="h-3.5 w-3.5" />} />
                            {deplie(`s:${s.id}`, arbre.length) && s.agences.map(a => (
                                <div key={a.id}>
                                    <Branche libelle={a.nom} ouvert={deplie(`a:${s.id}:${a.id}`, s.agences.length)} onClick={() => basculer(`a:${s.id}:${a.id}`, s.agences.length)} niveau={1} icone={<MapPin className="h-3.5 w-3.5" />} />
                                    {deplie(`a:${s.id}:${a.id}`, s.agences.length) && a.secteurs.map(se => (
                                        <div key={se.id}>
                                            <Branche libelle={se.nom} ouvert={deplie(`e:${s.id}:${a.id}:${se.id}`, a.secteurs.length)} onClick={() => basculer(`e:${s.id}:${a.id}:${se.id}`, a.secteurs.length)} niveau={2} icone={<FolderOpen className="h-3.5 w-3.5" />} compte={se.clients.length} />
                                            {deplie(`e:${s.id}:${a.id}:${se.id}`, a.secteurs.length) && se.clients.map(cl => (
                                                <button key={cl.id} type="button" onClick={() => { setClientId(cl.id); setContratId(null); }}
                                                    className={cn('flex w-full items-center gap-2 rounded-md py-1 pl-12 pr-2 text-left hover:bg-muted', clientId === cl.id && 'bg-primary/10 font-medium')}>
                                                    <span className="min-w-0 flex-1 truncate">{cl.nom}</span>
                                                    <span className="flex shrink-0 gap-0.5">{(Object.keys(cl.etats) as EtatContrat[]).filter(e => cl.etats[e]).map(e => <span key={e} title={`${cl.etats[e]} ${LIBELLE_ETAT[e].toLowerCase()}`} className={cn('h-2 w-2 rounded-full', TON_ETAT[e].point)} />)}</span>
                                                </button>
                                            ))}
                                        </div>
                                    ))}
                                </div>
                            ))}
                        </div>
                    ))}
                </CardContent>
            </Card>

            {/* Contrats du client */}
            <Card className="lg:max-h-[calc(100vh-14rem)] lg:overflow-y-auto">
                <CardHeader className="pb-2">
                    <CardTitle className="flex items-center gap-2 text-sm"><Users className="h-4 w-4" />{client ? client.name : 'Contrats'}</CardTitle>
                    {client && <p className="text-xs text-muted-foreground">{contratsDuClient.length} contrat{contratsDuClient.length > 1 ? 's' : ''}</p>}
                </CardHeader>
                <CardContent className="space-y-2">
                    {!client && <p className="py-6 text-center text-sm text-muted-foreground">Choisissez un client dans l&apos;arborescence.</p>}
                    {client && contratsDuClient.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">Aucun contrat.</p>}
                    {contratsDuClient.map(({ k, etat }) => (
                        <button key={k.id} type="button" onClick={() => setContratId(k.id)}
                            className={cn('w-full rounded-lg border p-3 text-left transition-colors hover:border-primary/50 hover:bg-muted/40', contratId === k.id && 'border-primary bg-primary/5')}>
                            <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-xs text-muted-foreground">{k.contractNumber ?? '—'}</span>
                                <PastilleEtat etat={etat} />
                            </div>
                            <div className="mt-1 line-clamp-2 text-sm font-medium">{k.label || k.name || 'Sans libellé'}</div>
                            <div className="mt-1 text-xs text-muted-foreground">{fr(jourDe(k.startDate))} → {fr(jourDe(k.endDate)) || '…'}</div>
                        </button>
                    ))}
                </CardContent>
            </Card>

            {/* Synthèse du contrat */}
            {contrat ? <SyntheseContrat key={contrat.id} contrat={contrat} etat={etatContrat(contrat, aujourdhui)} isAdmin={isAdmin} />
                : <Card><CardContent className="flex h-64 flex-col items-center justify-center gap-2 text-sm text-muted-foreground"><FileText className="h-8 w-8" />Choisissez un contrat pour voir ses documents.</CardContent></Card>}
        </div>
    );
}

function Branche({ libelle, ouvert, onClick, niveau, icone, compte }: { libelle: string; ouvert: boolean; onClick: () => void; niveau: number; icone: React.ReactNode; compte?: number }) {
    return (
        <button type="button" onClick={onClick} aria-expanded={ouvert} className="flex w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left hover:bg-muted" style={{ paddingLeft: `${niveau * 16 + 4}px` }}>
            {ouvert ? <ChevronDown className="h-3.5 w-3.5 shrink-0" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0" />}
            <span className="text-muted-foreground">{icone}</span>
            <span className={cn('min-w-0 flex-1 truncate', niveau === 0 && 'font-semibold')}>{libelle}</span>
            {compte !== undefined && <span className="text-xs text-muted-foreground">{compte}</span>}
        </button>
    );
}

type ContratAffiche = { id: string; contractNumber?: string; label?: string; name?: string; clientName: string; startDate: unknown; endDate: unknown; noticePeriod?: string; tacitRenewal?: boolean };

function SyntheseContrat({ contrat, etat, isAdmin }: { contrat: ContratAffiche; etat: EtatContrat; isAdmin: boolean }) {
    const { toast } = useToast();
    const confirmer = useConfirm();
    const [docs, setDocs] = useState<DocumentsContrat | null>(null);
    const [erreur, setErreur] = useState<string | null>(null);
    const [ajout, setAjout] = useState<{ nom: string; categorie: string; fichier: File | null; enCours: boolean } | null>(null);
    const charger = useCallback(async () => {
        const r = await documentsContratAction(contrat.id);
        if (r.success) { setDocs(r.data); setErreur(null); } else setErreur(r.error);
    }, [contrat.id]);
    useEffect(() => { void charger(); }, [charger]);

    const ajouter = async () => {
        if (!ajout || !ajout.nom.trim() || !pieceValide(ajout.fichier)) return;
        setAjout({ ...ajout, enCours: true });
        try {
            const piece = await deposerPiece(ajout.fichier, contrat.id, 'annexes');
            const r = await ajouterAnnexeAction(contrat.id, { nom: ajout.nom, categorie: ajout.categorie, url: piece.documentUrl, fichier: piece.documentName });
            if (!r.success) throw new Error(r.error);
            setAjout(null);
            toast({ title: 'Annexe ajoutée', description: ajout.nom });
            await charger();
        } catch (e) {
            toast({ title: 'Ajout impossible', description: e instanceof Error ? e.message : '', variant: 'destructive' });
            setAjout(a => a && { ...a, enCours: false });
        }
    };
    const retirer = async (d: DocContratheque) => {
        if (!d.annexeId || !(await confirmer({ title: `Retirer l'annexe « ${d.titre} » ?`, description: 'Elle n\'apparaîtra plus dans la contrathèque.', confirmLabel: 'Retirer', destructive: true }))) return;
        const r = await retirerAnnexeAction(contrat.id, d.annexeId);
        if (!r.success) { toast({ title: 'Retrait impossible', description: r.error, variant: 'destructive' }); return; }
        await charger();
    };

    const vides = docs ? CATEGORIES.filter(c => docs.categories[c.id].length === 0 && c.id !== 'annexe') : [];
    return (
        <div className="space-y-4">
            <Card>
                <CardContent className="flex flex-wrap items-start justify-between gap-3 pt-6">
                    <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-sm text-muted-foreground">{contrat.contractNumber}</span>
                            <PastilleEtat etat={etat} />
                        </div>
                        <h2 className="text-lg font-semibold leading-tight">{contrat.label || contrat.name || 'Sans libellé'}</h2>
                        <p className="text-sm text-muted-foreground">{contrat.clientName} · du {fr(jourDe(contrat.startDate))} au {fr(jourDe(contrat.endDate)) || '…'}{contrat.noticePeriod ? ` · préavis ${contrat.noticePeriod}` : ''}{contrat.tacitRenewal ? ' · tacite reconduction' : ''}</p>
                    </div>
                    <Button asChild variant="outline" size="sm"><Link href={`/contracts/${contrat.id}`}><ExternalLink className="mr-2 h-4 w-4" />Fiche du contrat</Link></Button>
                </CardContent>
            </Card>

            {erreur && <p className="text-sm text-destructive">{erreur}</p>}
            {!docs && !erreur && <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Chargement des documents…</div>}
            {docs && (
                <>
                    {/* Synthèse : une tuile par typologie, avec le nombre de documents. */}
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {CATEGORIES.map(c => {
                            const n = docs.categories[c.id].length;
                            return (
                                <a key={c.id} href={`#cq-${c.id}`} className={cn('rounded-lg border p-3 transition-colors hover:border-primary/50', n ? TON_CATEGORIE[c.id].fond : 'opacity-60')}>
                                    <div className="flex items-center gap-1.5 text-xs font-medium"><span className={cn('h-2 w-2 rounded-full', TON_CATEGORIE[c.id].point)} />{c.libelle}</div>
                                    <div className={cn('mt-1 text-2xl font-semibold tabular-nums', n && TON_CATEGORIE[c.id].texte)}>{n}</div>
                                </a>
                            );
                        })}
                    </div>

                    {CATEGORIES.filter(c => docs.categories[c.id].length > 0 || c.id === 'annexe').map(c => (
                        <Card key={c.id} id={`cq-${c.id}`}>
                            <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0 pb-2">
                                <div>
                                    <CardTitle className="flex items-center gap-2 text-sm"><span className={cn('h-2.5 w-2.5 rounded-full', TON_CATEGORIE[c.id].point)} />{c.libelle}</CardTitle>
                                    <p className="text-xs text-muted-foreground">{c.description}</p>
                                </div>
                                {c.id === 'annexe' && isAdmin && <Button size="sm" variant="outline" onClick={() => setAjout({ nom: '', categorie: 'Autre', fichier: null, enCours: false })}><Plus className="mr-1 h-4 w-4" />Ajouter</Button>}
                            </CardHeader>
                            <CardContent className="space-y-1.5">
                                {docs.categories[c.id].length === 0 && <p className="text-sm text-muted-foreground">Aucun document annexe{isAdmin ? '' : ' (ajoutés par un administrateur)'}.</p>}
                                {docs.categories[c.id].map(d => (
                                    <div key={d.id} className="flex items-start gap-3 rounded-md border p-2.5">
                                        <div className={cn('mt-0.5 rounded-md p-1.5', TON_CATEGORIE[c.id].fond, TON_CATEGORIE[c.id].texte)}>{d.categorie === 'annexe' ? <Paperclip className="h-4 w-4" /> : <FileText className="h-4 w-4" />}</div>
                                        <div className="min-w-0 flex-1">
                                            <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
                                                <span>{d.titre}</span>
                                                {d.date && <span className="text-xs font-normal text-muted-foreground">{fr(d.date)}</span>}
                                                {d.etat && <Badge variant="outline" className={cn('text-xs', ETAT_DOC[d.etat].classe)}>{ETAT_DOC[d.etat].libelle}</Badge>}
                                            </div>
                                            {d.resume && <p className="text-xs text-muted-foreground">{d.resume}</p>}
                                            {d.fichier && d.fichier !== d.titre && <p className="truncate text-xs text-muted-foreground">{d.fichier}</p>}
                                        </div>
                                        <div className="flex shrink-0 gap-1">
                                            {d.url ? <Button asChild size="sm" variant="ghost" className="h-8"><a href={d.url} target="_blank" rel="noopener noreferrer"><ExternalLink className="mr-1 h-3.5 w-3.5" />Ouvrir</a></Button>
                                                : <span className="px-2 text-xs text-muted-foreground">sans pièce</span>}
                                            {d.annexeId && isAdmin && <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive" onClick={() => retirer(d)} aria-label={`Retirer ${d.titre}`}><Trash2 className="h-4 w-4" /></Button>}
                                        </div>
                                    </div>
                                ))}
                            </CardContent>
                        </Card>
                    ))}
                    {vides.length > 0 && <p className="text-xs text-muted-foreground">Aucun document : {vides.map(v => v.libelle.charAt(0).toLowerCase() + v.libelle.slice(1)).join(', ')}.</p>}
                </>
            )}

            <Dialog open={!!ajout} onOpenChange={o => { if (!o) setAjout(null); }}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Ajouter un document annexe</DialogTitle>
                        <DialogDescription>{contrat.contractNumber} — {contrat.label || contrat.name}. Il complète les documents du contrat ; il n&apos;est pas soumis à validation.</DialogDescription>
                    </DialogHeader>
                    {ajout && (
                        <div className="space-y-3">
                            <div className="space-y-1.5"><Label htmlFor="ax-nom">Nom du document</Label><Input id="ax-nom" value={ajout.nom} onChange={e => setAjout({ ...ajout, nom: e.target.value })} placeholder="ex. Inventaire des installations 2026" /></div>
                            <div className="space-y-1.5"><Label>Catégorie</Label>
                                <Select value={ajout.categorie} onValueChange={v => setAjout({ ...ajout, categorie: v })}>
                                    <SelectTrigger><SelectValue /></SelectTrigger>
                                    <SelectContent>{CATEGORIES_ANNEXE.map(x => <SelectItem key={x} value={x}>{x}</SelectItem>)}</SelectContent>
                                </Select>
                            </div>
                            <PieceJustificative fichier={ajout.fichier} onChange={f => setAjout({ ...ajout, fichier: f, nom: ajout.nom || (f?.name.replace(/\.[^.]+$/, '') ?? '') })} libelle="Fichier" />
                        </div>
                    )}
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setAjout(null)}>Annuler</Button>
                        <Button disabled={!ajout || !ajout.nom.trim() || !pieceValide(ajout.fichier) || ajout.enCours} onClick={ajouter}>{ajout?.enCours ? 'Ajout…' : 'Ajouter'}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
