'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Download, FileDown, Loader2, RefreshCw, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Indicateur } from '@/components/fiches/fiche';
import { useToast } from '@/hooks/use-toast';
import { useData } from '@/context/data-context';
import type { ProfilExportComptable } from '@/lib/comptabilite/export';
import { annulerLotAction, exporterAction, fichierDuLotAction, lotsExportAction, preparerExportAction, profilsExportAction } from '@/lib/comptabilite/actions';
import type { FichierExport, LotExport, Preparation } from '@/services/export-comptable-admin';

/**
 * Export comptable : factures émises et avoirs d'une période, jamais encore exportés, dans le fichier décrit par un
 * profil (Paramétrage › Export comptable). Chaque export crée un lot numéroté et marque ses pièces, qui ne sont plus
 * proposées ensuite. Un administrateur peut annuler un lot (motif obligatoire) pour le renvoyer.
 */

const eur = (n: number) => n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
const jour = (d?: string) => (d ? new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString('fr-FR') : '—');
const dateHeure = (d?: string) => (d ? new Date(d).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const STATUTS: Record<LotExport['statut'], { label: string; variant: 'default' | 'secondary' | 'destructive' | 'outline' }> = {
    exporte: { label: 'Exporté', variant: 'default' }, annule: { label: 'Annulé', variant: 'destructive' },
    en_cours: { label: 'En cours', variant: 'secondary' }, abandonne: { label: 'Abandonné', variant: 'outline' },
};

function telecharger(f: FichierExport) {
    const octets = Uint8Array.from(atob(f.base64), c => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([octets], { type: 'application/octet-stream' }));
    const a = document.createElement('a');
    a.href = url; a.download = f.nom; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function moisPrecedent(): [string, string] {
    const d = new Date();
    const debut = new Date(d.getFullYear(), d.getMonth() - 1, 1), fin = new Date(d.getFullYear(), d.getMonth(), 0);
    const iso = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    return [iso(debut), iso(fin)];
}

export default function ExportComptablePage() {
    const { toast } = useToast();
    const { companies, isAdmin } = useData();
    const [profils, setProfils] = useState<ProfilExportComptable[] | null>(null);
    const [profilId, setProfilId] = useState('');
    const [societe, setSociete] = useState('toutes');
    const [[du, au], setPeriode] = useState<[string, string]>(moisPrecedent);
    const [prep, setPrep] = useState<Preparation | null>(null);
    const [chargement, setChargement] = useState(false);
    const [envoi, setEnvoi] = useState(false);
    const [lots, setLots] = useState<Omit<LotExport, 'profil'>[]>([]);
    const [aAnnuler, setAAnnuler] = useState<Omit<LotExport, 'profil'> | null>(null);
    const [motif, setMotif] = useState('');

    const erreur = useCallback((titre: string, e: string) => toast({ title: titre, description: e, variant: 'destructive' }), [toast]);
    const chargerLots = useCallback(async () => { const r = await lotsExportAction(); if (r.success) setLots(r.data); }, []);

    useEffect(() => {
        (async () => {
            const r = await profilsExportAction();
            if (!r.success) { erreur('Profils indisponibles', r.error); setProfils([]); return; }
            const actifs = r.data.filter(p => p.actif);
            setProfils(actifs);
            if (actifs.length) setProfilId(id => id || actifs[0].id);
        })();
        chargerLots();
    }, [erreur, chargerLots]);

    const profil = profils?.find(p => p.id === profilId);
    const societes = useMemo(() => companies.filter(c => !profil?.companyIds?.length || profil.companyIds.includes(c.id)), [companies, profil]);
    const selection = useMemo(() => ({ profilId, du, au, ...(societe !== 'toutes' && { companyId: societe }) }), [profilId, du, au, societe]);

    const preparer = useCallback(async () => {
        if (!profilId || !du || !au) return;
        setChargement(true);
        const r = await preparerExportAction(selection);
        setChargement(false);
        if (r.success) setPrep(r.data); else { setPrep(null); erreur('Préparation impossible', r.error); }
    }, [selection, profilId, du, au, erreur]);
    useEffect(() => { preparer(); }, [preparer]);

    const exporterMaintenant = async () => {
        setEnvoi(true);
        const r = await exporterAction(selection);
        setEnvoi(false);
        if (!r.success) { erreur('Export refusé', r.error); preparer(); return; }
        telecharger(r.data.fichier);
        toast({ title: `Lot ${r.data.lot.numero} exporté`, description: `${r.data.lot.pieces.length} pièce(s) marquées « exportées en comptabilité ».` });
        preparer(); chargerLots();
    };

    const annuler = async () => {
        if (!aAnnuler) return;
        const r = await annulerLotAction(aAnnuler.id, motif);
        if (!r.success) { erreur('Annulation impossible', r.error); return; }
        toast({ title: `Lot ${aAnnuler.numero} annulé`, description: 'Ses pièces peuvent de nouveau être exportées.' });
        setAAnnuler(null); setMotif(''); preparer(); chargerLots();
    };

    const fichierLot = async (id: string) => {
        const r = await fichierDuLotAction(id);
        if (r.success) telecharger(r.data); else erreur('Fichier indisponible', r.error);
    };

    const enAnomalie = prep?.aExporter.filter(l => l.anomalies.length) ?? [];

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-2xl font-bold tracking-tight">Export comptable</h1>
                <p className="text-sm text-muted-foreground">
                    Factures émises et avoirs non encore exportés, au format du profil choisi. Chaque export crée un lot et marque ses pièces : elles ne repartent pas en comptabilité.
                </p>
            </div>

            {profils && profils.length === 0 ? (
                <Card><CardContent className="py-6 text-sm text-muted-foreground">
                    Aucun profil d&apos;export actif. Créez-en un dans <Link href="/settings?tab=export_comptable" className="underline">Paramétrage › Export comptable</Link>.
                </CardContent></Card>
            ) : (
                <Card>
                    <CardContent className="flex flex-wrap items-end gap-4 pt-6">
                        <div className="space-y-1.5">
                            <Label>Profil d&apos;export</Label>
                            <Select value={profilId} onValueChange={setProfilId}>
                                <SelectTrigger className="w-64"><SelectValue placeholder="Choisir…" /></SelectTrigger>
                                <SelectContent>{(profils ?? []).map(p => <SelectItem key={p.id} value={p.id}>{p.nom}</SelectItem>)}</SelectContent>
                            </Select>
                        </div>
                        <div className="space-y-1.5">
                            <Label>Société</Label>
                            <Select value={societe} onValueChange={setSociete}>
                                <SelectTrigger className="w-56"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="toutes">{profil?.companyIds?.length ? 'Sociétés du profil' : 'Toutes'}</SelectItem>
                                    {societes.map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="space-y-1.5"><Label htmlFor="du">Du</Label><Input id="du" type="date" value={du} onChange={e => setPeriode([e.target.value, au])} className="w-40" /></div>
                        <div className="space-y-1.5"><Label htmlFor="au">Au</Label><Input id="au" type="date" value={au} onChange={e => setPeriode([du, e.target.value])} className="w-40" /></div>
                        <Button variant="outline" onClick={preparer} disabled={chargement || !profilId}>
                            {chargement ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}Actualiser
                        </Button>
                        <Button className="ml-auto" onClick={exporterMaintenant} disabled={envoi || chargement || !prep || !prep.aExporter.length || enAnomalie.length > 0}>
                            {envoi ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileDown className="mr-2 h-4 w-4" />}
                            Exporter {prep?.aExporter.length ?? 0} pièce(s)
                        </Button>
                    </CardContent>
                </Card>
            )}

            {prep && (
                <>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                        <Indicateur titre="Pièces à exporter" valeur={String(prep.totaux.pieces)} detail={`${prep.dejaExportees.length} déjà exportée(s) sur la période`} />
                        <Indicateur titre="Lignes du fichier" valeur={String(prep.totaux.ecritures)} detail={profil?.niveau === 'pieces' ? 'une par pièce' : 'écritures'} />
                        <Indicateur titre="Débit / Crédit" valeur={eur(prep.totaux.debit)} detail={prep.totaux.debit === prep.totaux.credit ? 'équilibré' : `crédit ${eur(prep.totaux.credit)}`} alerte={prep.totaux.debit !== prep.totaux.credit} />
                        <Indicateur titre="Total TTC" valeur={eur(prep.totaux.ttc)} detail={`HT ${eur(prep.totaux.ht)} · TVA ${eur(prep.totaux.tva)}`} />
                        <Indicateur titre="Anomalies" valeur={String(prep.anomalies)} detail={prep.anomalies ? "à corriger avant l'export" : 'aucune'} alerte={prep.anomalies > 0} />
                    </div>

                    {enAnomalie.length > 0 && (
                        <Card className="border-amber-300">
                            <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-base"><AlertTriangle className="h-4 w-4 text-amber-600" />Pièces en anomalie</CardTitle>
                                <CardDescription>L&apos;export est bloqué tant qu&apos;elles ne sont pas corrigées (comptes dans le profil, code client, analytique…).</CardDescription></CardHeader>
                            <CardContent><ul className="space-y-1 text-sm">{enAnomalie.slice(0, 50).map(l => <li key={l.id}><span className="font-mono">{l.numero}</span> — {l.client} : {l.anomalies.join(' ; ')}</li>)}</ul></CardContent>
                        </Card>
                    )}

                    <Card>
                        <CardHeader className="pb-2"><CardTitle className="text-base">Pièces à exporter</CardTitle></CardHeader>
                        <CardContent>
                            {prep.aExporter.length === 0 ? <p className="text-sm text-muted-foreground">Aucune pièce à exporter sur cette période.</p> : (
                                <Table>
                                    <TableHeader><TableRow><TableHead>Pièce</TableHead><TableHead>Date</TableHead><TableHead>Client</TableHead><TableHead className="text-right">HT</TableHead><TableHead className="text-right">TVA</TableHead><TableHead className="text-right">TTC</TableHead></TableRow></TableHeader>
                                    <TableBody>
                                        {prep.aExporter.slice(0, 300).map(l => (
                                            <TableRow key={l.id} className={l.anomalies.length ? 'bg-amber-50' : ''}>
                                                <TableCell><Link href={l.type === 'avoir' ? '/credit-notes' : `/invoices/${l.id}`} className="font-mono text-xs hover:underline">{l.numero}</Link>{l.type === 'avoir' && <Badge variant="outline" className="ml-2">Avoir</Badge>}</TableCell>
                                                <TableCell>{jour(l.date)}</TableCell><TableCell>{l.client}</TableCell>
                                                <TableCell className="text-right">{eur(l.ht)}</TableCell><TableCell className="text-right">{eur(l.tva)}</TableCell><TableCell className="text-right">{eur(l.ttc)}</TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            )}
                            {prep.aExporter.length > 300 && <p className="mt-2 text-xs text-muted-foreground">300 premières pièces affichées sur {prep.aExporter.length} (toutes seront exportées).</p>}
                        </CardContent>
                    </Card>

                    {prep.apercu && (
                        <Card>
                            <CardHeader className="pb-2"><CardTitle className="text-base">Aperçu du fichier</CardTitle><CardDescription>Premières pièces, au format du profil.</CardDescription></CardHeader>
                            <CardContent><pre className="max-h-64 overflow-auto rounded bg-muted p-3 text-xs">{prep.apercu}</pre></CardContent>
                        </Card>
                    )}
                </>
            )}

            <Card>
                <CardHeader className="pb-2"><CardTitle className="text-base">Lots exportés</CardTitle><CardDescription>Fichier de chaque lot à nouveau téléchargeable (copie conforme). Annulation réservée aux administrateurs.</CardDescription></CardHeader>
                <CardContent>
                    {lots.length === 0 ? <p className="text-sm text-muted-foreground">Aucun export pour le moment.</p> : (
                        <Table>
                            <TableHeader><TableRow><TableHead>Lot</TableHead><TableHead>Exporté le</TableHead><TableHead>Par</TableHead><TableHead>Période</TableHead><TableHead>Profil</TableHead><TableHead className="text-right">Pièces</TableHead><TableHead className="text-right">TTC</TableHead><TableHead>Statut</TableHead><TableHead /></TableRow></TableHeader>
                            <TableBody>
                                {lots.map(l => (
                                    <TableRow key={l.id}>
                                        <TableCell className="font-mono text-xs">{l.numero}</TableCell>
                                        <TableCell>{dateHeure(l.creeLe)}</TableCell><TableCell className="text-xs">{l.par}</TableCell>
                                        <TableCell className="text-xs">{jour(l.du)} → {jour(l.au)}{l.societe ? ` · ${l.societe}` : ''}</TableCell>
                                        <TableCell className="text-xs">{l.profilNom}</TableCell>
                                        <TableCell className="text-right">{l.pieces?.length ?? 0}</TableCell>
                                        <TableCell className="text-right">{l.totaux ? eur(l.totaux.ttc) : '—'}</TableCell>
                                        <TableCell>
                                            <Badge variant={STATUTS[l.statut]?.variant ?? 'outline'}>{STATUTS[l.statut]?.label ?? l.statut}</Badge>
                                            {l.annulation && <p className="mt-1 max-w-[220px] text-xs text-muted-foreground" title={l.annulation.motif}>le {dateHeure(l.annulation.le)} par {l.annulation.par} : {l.annulation.motif}</p>}
                                        </TableCell>
                                        <TableCell className="whitespace-nowrap text-right">
                                            {l.fichier && <Button size="sm" variant="ghost" onClick={() => fichierLot(l.id)} title={`SHA-256 ${l.fichier.sha256}`}><Download className="h-4 w-4" /></Button>}
                                            {isAdmin && l.statut === 'exporte' && <Button size="sm" variant="ghost" onClick={() => { setAAnnuler(l); setMotif(''); }} title="Annuler le lot"><Undo2 className="h-4 w-4" /></Button>}
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    )}
                </CardContent>
            </Card>

            <Dialog open={!!aAnnuler} onOpenChange={o => !o && setAAnnuler(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Annuler le lot {aAnnuler?.numero}</DialogTitle>
                        <DialogDescription>
                            Ses {aAnnuler?.pieces?.length ?? 0} pièce(s) ne seront plus marquées « exportées » et repartiront au prochain export. À faire seulement si le fichier n&apos;a pas été intégré en comptabilité, ou après sa suppression dans l&apos;outil comptable.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-1.5"><Label htmlFor="motif">Motif (obligatoire)</Label><Textarea id="motif" value={motif} onChange={e => setMotif(e.target.value)} placeholder="Ex. : fichier rejeté par l'outil comptable (compte 706 erroné)" /></div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setAAnnuler(null)}>Fermer</Button>
                        <Button variant="destructive" onClick={annuler} disabled={!motif.trim()}>Annuler le lot</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
