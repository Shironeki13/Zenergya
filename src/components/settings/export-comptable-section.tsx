'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Copy, Edit, Loader2, PlusCircle, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { useToast } from '@/hooks/use-toast';
import { useData } from '@/context/data-context';
import {
    PIECE_EXEMPLE, SOURCES, anomaliesPiece, controlerProfil, genererFichier, profilParDefaut,
    type ColonneExport, type ProfilExportComptable, type SourceColonne,
} from '@/lib/comptabilite/export';
import { enregistrerProfilAction, profilsExportAction, supprimerProfilAction } from '@/lib/comptabilite/actions';

/**
 * Paramétrage › Export comptable : profils décrivant le fichier attendu par l'outil comptable (format, comptes,
 * colonnes), avec un aperçu en direct sur une facture exemple.
 */

type Brouillon = Omit<ProfilExportComptable, 'id'> & { id?: string };
const SEPARATEURS: Record<string, string> = { ';': 'Point-virgule ( ; )', ',': 'Virgule ( , )', '\t': 'Tabulation', '|': 'Barre ( | )' };

function Champ({ label, children, aide }: { label: string; children: React.ReactNode; aide?: string }) {
    return <div className="space-y-1"><Label className="text-xs">{label}</Label>{children}{aide && <p className="text-[11px] text-muted-foreground">{aide}</p>}</div>;
}

function Choix<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: Record<string, string> }) {
    return (
        <Select value={value} onValueChange={v => onChange(v as T)}>
            <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(options).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
        </Select>
    );
}

function EditeurProfil({ initial, onClose, onSaved }: { initial: Brouillon; onClose: () => void; onSaved: () => void }) {
    const { toast } = useToast();
    const { companies, activities, vatRates } = useData();
    const [p, setP] = useState<Brouillon>(initial);
    const [envoi, setEnvoi] = useState(false);
    const maj = <K extends keyof Brouillon>(k: K, v: Brouillon[K]) => setP(x => ({ ...x, [k]: v }));
    const fichier = <K extends keyof Brouillon['fichier']>(k: K, v: Brouillon['fichier'][K]) => setP(x => ({ ...x, fichier: { ...x.fichier, [k]: v } }));
    const comptes = <K extends keyof Brouillon['comptes']>(k: K, v: Brouillon['comptes'][K]) => setP(x => ({ ...x, comptes: { ...x.comptes, [k]: v } }));
    const colonne = (i: number, c: Partial<ColonneExport>) => setP(x => ({ ...x, colonnes: x.colonnes.map((y, j) => (j === i ? { ...y, ...c } : y)) }));
    const deplacer = (i: number, d: -1 | 1) => setP(x => { const l = [...x.colonnes]; const j = i + d; if (j < 0 || j >= l.length) return x; [l[i], l[j]] = [l[j], l[i]]; return { ...x, colonnes: l }; });

    const erreurs = useMemo(() => controlerProfil(p), [p]);
    const apercu = useMemo(() => {
        const complet = { ...p, id: 'apercu' } as ProfilExportComptable;
        try { return { texte: genererFichier(complet, [PIECE_EXEMPLE], { lot: 'EXC-2026-0001' }), anomalies: anomaliesPiece(complet, PIECE_EXEMPLE) }; } catch { return { texte: '', anomalies: [] }; }
    }, [p]);
    const tauxTva = useMemo(() => [...new Set((vatRates ?? []).map(v => String(Math.round(Number(v.rate) * 100) / 100)))].sort((a, b) => Number(b) - Number(a)), [vatRates]);

    const enregistrer = async () => {
        setEnvoi(true);
        const r = await enregistrerProfilAction(p);
        setEnvoi(false);
        if (!r.success) { toast({ title: 'Enregistrement impossible', description: r.error, variant: 'destructive' }); return; }
        toast({ title: 'Profil enregistré', description: r.data.nom });
        onSaved();
    };

    return (
        <Dialog open onOpenChange={o => !o && onClose()}>
            <DialogContent className="max-h-[92vh] max-w-6xl overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>{p.id ? 'Modifier le profil d\'export' : 'Nouveau profil d\'export'}</DialogTitle>
                    <DialogDescription>Décrivez le fichier attendu par votre outil comptable ; l&apos;aperçu en bas se met à jour sur une facture exemple.</DialogDescription>
                </DialogHeader>

                <div className="grid gap-6 lg:grid-cols-2">
                    <section className="space-y-3">
                        <h3 className="text-sm font-semibold">Général</h3>
                        <div className="grid grid-cols-2 gap-3">
                            <Champ label="Nom du profil"><Input className="h-8" value={p.nom} onChange={e => maj('nom', e.target.value)} /></Champ>
                            <Champ label="Actif"><div className="flex h-8 items-center"><Switch checked={p.actif} onCheckedChange={v => maj('actif', v)} /></div></Champ>
                        </div>
                        <Champ label="Sociétés concernées" aide="Aucune cochée : toutes les sociétés.">
                            <div className="flex flex-wrap gap-3">{companies.map(c => (
                                <label key={c.id} className="flex items-center gap-1.5 text-sm">
                                    <Checkbox checked={p.companyIds.includes(c.id)} onCheckedChange={v => maj('companyIds', v === true ? [...p.companyIds, c.id] : p.companyIds.filter(x => x !== c.id))} />{c.name}
                                </label>
                            ))}</div>
                        </Champ>

                        <h3 className="pt-2 text-sm font-semibold">Fichier</h3>
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                            <Champ label="Format"><Choix value={p.fichier.format} onChange={v => fichier('format', v)} options={{ delimite: 'Délimité (CSV, TXT)', positions: 'Positions fixes' }} /></Champ>
                            {p.fichier.format === 'delimite' && <Champ label="Séparateur"><Choix value={p.fichier.separateur} onChange={v => fichier('separateur', v)} options={SEPARATEURS} /></Champ>}
                            <Champ label="Encodage"><Choix value={p.fichier.encodage} onChange={v => fichier('encodage', v)} options={{ utf8bom: 'UTF-8 (avec BOM, Excel)', utf8: 'UTF-8', windows1252: 'ANSI (Windows-1252)' }} /></Champ>
                            <Champ label="Fin de ligne"><Choix value={p.fichier.finLigne} onChange={v => fichier('finLigne', v)} options={{ crlf: 'Windows (CRLF)', lf: 'Unix (LF)' }} /></Champ>
                            <Champ label="Format des dates" aide="JJ, MM, AAAA, AA"><Input className="h-8" value={p.fichier.formatDate} onChange={e => fichier('formatDate', e.target.value)} /></Champ>
                            <Champ label="Décimales"><Choix value={p.fichier.decimal} onChange={v => fichier('decimal', v)} options={{ ',': 'Virgule (1234,56)', '.': 'Point (1234.56)', aucun: 'En centimes (123456)' }} /></Champ>
                            <Champ label="Ligne d'en-tête"><div className="flex h-8 items-center"><Switch checked={p.fichier.entete} onCheckedChange={v => fichier('entete', v)} /></div></Champ>
                            {p.fichier.format === 'delimite' && <Champ label="Texte entre guillemets"><div className="flex h-8 items-center"><Switch checked={p.fichier.guillemets} onCheckedChange={v => fichier('guillemets', v)} /></div></Champ>}
                        </div>
                        <Champ label="Nom du fichier" aide="{societe} {du} {au} {lot} {date}"><Input className="h-8" value={p.fichier.nomFichier} onChange={e => fichier('nomFichier', e.target.value)} /></Champ>

                        <h3 className="pt-2 text-sm font-semibold">Contenu</h3>
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                            <Champ label="Une ligne par"><Choix value={p.niveau} onChange={v => maj('niveau', v)} options={{ ecritures: 'Écriture (client, produits, TVA)', pieces: 'Pièce (facture, avoir)' }} /></Champ>
                            {p.niveau === 'ecritures' && <Champ label="Produits regroupés par"><Choix value={p.regroupement} onChange={v => maj('regroupement', v)} options={{ analytique: 'Compte et analytique', compte: 'Compte', ligne: 'Ligne de facture' }} /></Champ>}
                            <Champ label="Analytique obligatoire"><div className="flex h-8 items-center"><Switch checked={p.analytiqueObligatoire} onCheckedChange={v => maj('analytiqueObligatoire', v)} /></div></Champ>
                            <Champ label="Code débit"><Input className="h-8" value={p.sens.debit} onChange={e => maj('sens', { ...p.sens, debit: e.target.value })} /></Champ>
                            <Champ label="Code crédit"><Input className="h-8" value={p.sens.credit} onChange={e => maj('sens', { ...p.sens, credit: e.target.value })} /></Champ>
                            <Champ label="Type facture / avoir"><div className="flex gap-1"><Input className="h-8" value={p.typesPiece.facture} onChange={e => maj('typesPiece', { ...p.typesPiece, facture: e.target.value })} /><Input className="h-8" value={p.typesPiece.avoir} onChange={e => maj('typesPiece', { ...p.typesPiece, avoir: e.target.value })} /></div></Champ>
                        </div>
                        <Champ label="Libellé des écritures" aide="{type} {numero} {client} {contrat} {periode}"><Input className="h-8" value={p.libelle} onChange={e => maj('libelle', e.target.value)} /></Champ>
                    </section>

                    <section className="space-y-3">
                        <h3 className="text-sm font-semibold">Comptes</h3>
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                            <Champ label="Journal des ventes"><Input className="h-8" value={p.comptes.journalVentes} onChange={e => comptes('journalVentes', e.target.value)} /></Champ>
                            <Champ label="Journal des avoirs"><Input className="h-8" value={p.comptes.journalAvoirs} onChange={e => comptes('journalAvoirs', e.target.value)} /></Champ>
                            <Champ label="Compte client"><Input className="h-8" value={p.comptes.client} onChange={e => comptes('client', e.target.value)} /></Champ>
                            <Champ label="Compte auxiliaire"><Choix value={p.comptes.auxiliaire} onChange={v => comptes('auxiliaire', v)} options={{ codeClient: 'Code client (CLI-…)', refClient: 'Réf. externe du client', aucun: 'Aucun' }} /></Champ>
                            <Champ label="Produit par défaut"><Input className="h-8" value={p.comptes.produitDefaut} onChange={e => comptes('produitDefaut', e.target.value)} /></Champ>
                            <Champ label="TVA par défaut"><Input className="h-8" value={p.comptes.tvaDefaut} onChange={e => comptes('tvaDefaut', e.target.value)} /></Champ>
                        </div>
                        <Champ label="Compte de produit par activité" aide="Vide : compte par défaut.">
                            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{activities.map(a => (
                                <div key={a.id} className="flex items-center gap-2"><span className="w-12 shrink-0 font-mono text-xs" title={a.label}>{a.code}</span>
                                    <Input className="h-8" placeholder={p.comptes.produitDefaut} value={p.comptes.produits[a.code] ?? ''} onChange={e => comptes('produits', { ...p.comptes.produits, [a.code]: e.target.value })} /></div>
                            ))}</div>
                        </Champ>
                        <Champ label="Compte de TVA par taux" aide="Vide : compte par défaut.">
                            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{tauxTva.map(t => (
                                <div key={t} className="flex items-center gap-2"><span className="w-12 shrink-0 text-xs">{t.replace('.', ',')} %</span>
                                    <Input className="h-8" placeholder={p.comptes.tvaDefaut} value={p.comptes.tva[t] ?? ''} onChange={e => comptes('tva', { ...p.comptes.tva, [t]: e.target.value })} /></div>
                            ))}</div>
                        </Champ>
                    </section>
                </div>

                <section className="space-y-2">
                    <div className="flex items-center justify-between">
                        <h3 className="text-sm font-semibold">Colonnes du fichier (dans l&apos;ordre)</h3>
                        <Button size="sm" variant="outline" onClick={() => maj('colonnes', [...p.colonnes, { titre: '', source: 'fixe', valeur: '' }])}><PlusCircle className="mr-1 h-4 w-4" />Colonne</Button>
                    </div>
                    <Table>
                        <TableHeader><TableRow><TableHead className="w-10">#</TableHead><TableHead>Titre (en-tête)</TableHead><TableHead>Contenu</TableHead><TableHead>Valeur fixe</TableHead><TableHead className="w-24">{p.fichier.format === 'positions' ? 'Largeur' : 'Long. max'}</TableHead>{p.fichier.format === 'positions' && <><TableHead className="w-32">Alignement</TableHead><TableHead className="w-28">Remplissage</TableHead></>}<TableHead /></TableRow></TableHeader>
                        <TableBody>
                            {p.colonnes.map((c, i) => (
                                <TableRow key={i}>
                                    <TableCell className="text-xs text-muted-foreground">{i + 1}</TableCell>
                                    <TableCell><Input className="h-8" value={c.titre} onChange={e => colonne(i, { titre: e.target.value })} /></TableCell>
                                    <TableCell>
                                        <Select value={c.source} onValueChange={v => colonne(i, { source: v as SourceColonne })}>
                                            <SelectTrigger className="h-8 w-60"><SelectValue /></SelectTrigger>
                                            <SelectContent>{SOURCES.filter(s => p.niveau === 'ecritures' || s.niveau !== 'ecritures').map(s => <SelectItem key={s.id} value={s.id}>{s.label}</SelectItem>)}</SelectContent>
                                        </Select>
                                    </TableCell>
                                    <TableCell>{c.source === 'fixe' ? <Input className="h-8" value={c.valeur ?? ''} onChange={e => colonne(i, { valeur: e.target.value })} /> : null}</TableCell>
                                    <TableCell><Input className="h-8" type="number" min={0} value={c.largeur ?? ''} onChange={e => colonne(i, { largeur: e.target.value ? Number(e.target.value) : undefined })} /></TableCell>
                                    {p.fichier.format === 'positions' && <>
                                        <TableCell><Choix value={c.alignement ?? 'gauche'} onChange={v => colonne(i, { alignement: v })} options={{ gauche: 'À gauche', droite: 'À droite' }} /></TableCell>
                                        <TableCell><Choix value={c.remplissage ?? ' '} onChange={v => colonne(i, { remplissage: v })} options={{ ' ': 'Espaces', '0': 'Zéros' }} /></TableCell>
                                    </>}
                                    <TableCell className="whitespace-nowrap text-right">
                                        <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => deplacer(i, -1)} disabled={i === 0} aria-label="Monter"><ArrowUp className="h-3.5 w-3.5" /></Button>
                                        <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => deplacer(i, 1)} disabled={i === p.colonnes.length - 1} aria-label="Descendre"><ArrowDown className="h-3.5 w-3.5" /></Button>
                                        <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => maj('colonnes', p.colonnes.filter((_, j) => j !== i))} aria-label="Retirer"><Trash2 className="h-3.5 w-3.5" /></Button>
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </section>

                <section className="space-y-2">
                    <h3 className="text-sm font-semibold">Aperçu (facture exemple : P1 à 5,5 % et P2 à 20 %)</h3>
                    {erreurs.length > 0 && <ul className="list-disc pl-5 text-sm text-destructive">{erreurs.map(e => <li key={e}>{e}</li>)}</ul>}
                    {apercu.anomalies.length > 0 && <p className="text-sm text-amber-700">Sur l&apos;exemple : {apercu.anomalies.join(' ; ')}.</p>}
                    <pre className="max-h-56 overflow-auto rounded bg-muted p-3 text-xs">{apercu.texte.replace(/\t/g, '⇥')}</pre>
                </section>

                <DialogFooter>
                    <Button variant="outline" onClick={onClose}>Fermer</Button>
                    <Button onClick={enregistrer} disabled={envoi || erreurs.length > 0}>{envoi && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Enregistrer</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

export function ExportComptableSection() {
    const { toast } = useToast();
    const [profils, setProfils] = useState<ProfilExportComptable[] | null>(null);
    const [edition, setEdition] = useState<Brouillon | null>(null);
    const [aSupprimer, setASupprimer] = useState<ProfilExportComptable | null>(null);

    const charger = useCallback(async () => {
        const r = await profilsExportAction();
        if (r.success) setProfils(r.data); else { setProfils([]); toast({ title: 'Profils indisponibles', description: r.error, variant: 'destructive' }); }
    }, [toast]);
    useEffect(() => { charger(); }, [charger]);

    const supprimer = async () => {
        if (!aSupprimer) return;
        const r = await supprimerProfilAction(aSupprimer.id);
        if (!r.success) toast({ title: 'Suppression impossible', description: r.error, variant: 'destructive' });
        setASupprimer(null); charger();
    };

    return (
        <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-4">
                <div>
                    <CardTitle>Export comptable</CardTitle>
                    <CardDescription>Profils d&apos;export vers l&apos;outil comptable : format du fichier, comptes (client, produits par activité, TVA par taux) et colonnes. Utilisés dans Facturation › Export comptable.</CardDescription>
                </div>
                <Button onClick={() => setEdition(profilParDefaut())}><PlusCircle className="mr-2 h-4 w-4" />Nouveau profil</Button>
            </CardHeader>
            <CardContent>
                {profils === null ? <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /> : profils.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Aucun profil. Le profil de départ (« Écritures de ventes », CSV point-virgule, débit / crédit) s&apos;adapte ensuite à votre outil comptable.</p>
                ) : (
                    <Table>
                        <TableHeader><TableRow><TableHead>Profil</TableHead><TableHead>Fichier</TableHead><TableHead>Lignes</TableHead><TableHead>Colonnes</TableHead><TableHead>État</TableHead><TableHead /></TableRow></TableHeader>
                        <TableBody>
                            {profils.map(p => (
                                <TableRow key={p.id}>
                                    <TableCell className="font-medium">{p.nom}</TableCell>
                                    <TableCell className="text-xs">{p.fichier.format === 'positions' ? 'Positions fixes' : `Délimité « ${p.fichier.separateur === '\t' ? 'tab' : p.fichier.separateur} »`} · {p.fichier.encodage === 'windows1252' ? 'ANSI' : 'UTF-8'}</TableCell>
                                    <TableCell className="text-xs">{p.niveau === 'pieces' ? 'Une par pièce' : 'Une par écriture'}</TableCell>
                                    <TableCell className="text-xs">{p.colonnes.length}</TableCell>
                                    <TableCell><Badge variant={p.actif ? 'default' : 'outline'}>{p.actif ? 'Actif' : 'Inactif'}</Badge></TableCell>
                                    <TableCell className="whitespace-nowrap text-right">
                                        <Button size="icon" variant="ghost" onClick={() => setEdition(p)} aria-label="Modifier"><Edit className="h-4 w-4" /></Button>
                                        <Button size="icon" variant="ghost" onClick={() => { const { id: _id, ...x } = p; setEdition({ ...x, nom: `${p.nom} (copie)` }); }} aria-label="Dupliquer"><Copy className="h-4 w-4" /></Button>
                                        <Button size="icon" variant="ghost" onClick={() => setASupprimer(p)} aria-label="Supprimer"><Trash2 className="h-4 w-4" /></Button>
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                )}
            </CardContent>
            {edition && <EditeurProfil initial={edition} onClose={() => setEdition(null)} onSaved={() => { setEdition(null); charger(); }} />}
            <AlertDialog open={!!aSupprimer} onOpenChange={o => !o && setASupprimer(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader><AlertDialogTitle>Supprimer le profil {aSupprimer?.nom} ?</AlertDialogTitle>
                        <AlertDialogDescription>Les lots déjà exportés gardent leur copie du profil : leurs fichiers restent téléchargeables.</AlertDialogDescription></AlertDialogHeader>
                    <AlertDialogFooter><AlertDialogCancel>Annuler</AlertDialogCancel><AlertDialogAction onClick={supprimer}>Supprimer</AlertDialogAction></AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </Card>
    );
}
