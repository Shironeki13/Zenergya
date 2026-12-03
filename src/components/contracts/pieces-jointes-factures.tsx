'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { FileText, Loader2, Paperclip, Trash2, Upload } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { updateContract } from '@/services/firestore';
import { LIBELLE_MODE, TAILLE_CIBLE, mo, type AnnexeFacture, type ModeAnnexe, type ModePiecesJointes, type PieceJointe } from '@/lib/billing/pieces-jointes';
import type { Contract } from '@/lib/types';

/** Adresse de consultation d'une pièce déposée pour un contrat. */
export const lienPiece = (contractId: string, p: { path: string }) =>
    `/api/pieces-factures?contractId=${encodeURIComponent(contractId)}&path=${encodeURIComponent(p.path)}`;

/** Bouton de dépôt (PDF, PNG ou JPEG) : renvoie la pièce enregistrée dans le stockage. */
export function BoutonDepotPiece({ contractId, onDepose, libelle = 'Déposer', taille = 'sm' }: {
    contractId: string; onDepose: (p: PieceJointe) => void; libelle?: string; taille?: 'sm' | 'icon';
}) {
    const { toast } = useToast();
    const input = useRef<HTMLInputElement>(null);
    const [envoi, setEnvoi] = useState(false);
    const deposer = async (f?: File) => {
        if (!f) return;
        setEnvoi(true);
        try {
            const form = new FormData();
            form.append('fichier', f);
            form.append('contractId', contractId);
            const r = await fetch('/api/pieces-factures', { method: 'POST', body: form });
            const j = await r.json();
            if (!r.ok) throw new Error(j.error ?? 'Dépôt impossible.');
            onDepose(j.piece);
            if (j.alerte) toast({ title: 'Pièce volumineuse', description: j.alerte });
        } catch (e) {
            toast({ title: 'Dépôt refusé', description: (e as Error).message, variant: 'destructive' });
        } finally {
            setEnvoi(false);
            if (input.current) input.current.value = '';
        }
    };
    return (
        <>
            <input ref={input} type="file" accept="application/pdf,image/png,image/jpeg" className="hidden" onChange={e => deposer(e.target.files?.[0])} />
            <Button type="button" variant="outline" size={taille} disabled={envoi} onClick={() => input.current?.click()} aria-label={libelle} title={libelle}>
                {envoi ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                {taille !== 'icon' && <span className="ml-1">{libelle}</span>}
            </Button>
        </>
    );
}

/** Nom, taille et lien d'une pièce déposée. */
export function LienPiece({ contractId, piece }: { contractId: string; piece: PieceJointe }) {
    return (
        <a href={lienPiece(contractId, piece)} target="_blank" rel="noopener noreferrer" className="inline-flex min-w-0 items-center gap-1 text-primary hover:underline">
            <FileText className="h-4 w-4 shrink-0" />
            <span className="truncate">{piece.nom}</span>
            <span className={`shrink-0 text-xs ${piece.taille > TAILLE_CIBLE ? 'text-amber-600' : 'text-muted-foreground'}`}>
                ({mo(piece.taille)}{piece.pages ? `, ${piece.pages} p.` : ''})
            </span>
        </a>
    );
}

/** Annexe sans champ `undefined` (refusé par Firestore dans un tableau). */
const propre = (a: AnnexeFacture): AnnexeFacture =>
    Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined && v !== '')) as AnnexeFacture;

/**
 * Pièces jointes aux factures du contrat : mode de transmission (séparées ou fusionnées) et annexes déposées en amont,
 * jointes à toutes les factures, à celles d'une période, ou à la prochaine seulement. Le bon de commande se dépose
 * sur son engagement (carte « Bons de commande / engagements »).
 */
export function PiecesJointesFacturesCard({ contract, sites, onSaved }: {
    contract: Contract; sites: { id: string; name: string }[]; onSaved: () => void;
}) {
    const { toast } = useToast();
    const [mode, setMode] = useState<ModePiecesJointes>(contract.modePiecesJointes ?? 'separees');
    const [annexes, setAnnexes] = useState<AnnexeFacture[]>(contract.annexesFacture ?? []);
    const [fiche, setFiche] = useState(!!contract.annexesGenerees?.revision);
    const [recap, setRecap] = useState(!!contract.annexesGenerees?.recapSites);
    const [enCours, setEnCours] = useState(false);
    useEffect(() => {
        setMode(contract.modePiecesJointes ?? 'separees'); setAnnexes(contract.annexesFacture ?? []); setFiche(!!contract.annexesGenerees?.revision); setRecap(!!contract.annexesGenerees?.recapSites);
    }, [contract.modePiecesJointes, contract.annexesFacture, contract.annexesGenerees]);

    const maj = (i: number, patch: Partial<AnnexeFacture>) => setAnnexes(l => l.map((a, j) => (j === i ? { ...a, ...patch } : a)));
    const initial = JSON.stringify({ m: contract.modePiecesJointes ?? 'separees', a: (contract.annexesFacture ?? []).map(propre), f: !!contract.annexesGenerees?.revision, r: !!contract.annexesGenerees?.recapSites });
    const dirty = JSON.stringify({ m: mode, a: annexes.map(propre), f: fiche, r: recap }) !== initial;
    const periodeInvalide = annexes.some(a => a.mode === 'periode' && a.du && a.au && a.au < a.du);

    const enregistrer = async () => {
        setEnCours(true);
        try {
            await updateContract(contract.id, { modePiecesJointes: mode, annexesFacture: annexes.map(propre), annexesGenerees: { ...contract.annexesGenerees, revision: fiche, recapSites: recap } });
            toast({ title: 'Enregistré', description: 'Pièces jointes aux factures mises à jour.' });
            onSaved();
        } catch (e) {
            toast({ title: 'Erreur', description: (e as Error).message || 'Enregistrement impossible.', variant: 'destructive' });
        } finally {
            setEnCours(false);
        }
    };

    return (
        <Card>
            <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base"><Paperclip className="h-4 w-4" /> Pièces jointes aux factures</CardTitle>
                <CardDescription>
                    Déposées avant l'émission et figées sur chaque facture émise. Valables pour toutes les factures du contrat, quel que soit leur mode d'envoi. Le bon de commande se dépose sur son engagement (carte « Bons de commande / engagements »).
                    Visez 4 Mo par pièce au plus (10 Mo maximum acceptés par Chorus Pro).
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
                <div className="max-w-md space-y-2">
                    <Label>Transmission</Label>
                    <Select value={mode} onValueChange={v => setMode(v as ModePiecesJointes)}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                            <SelectItem value="separees">Facture et pièces séparées</SelectItem>
                            <SelectItem value="fusionnees">Un seul PDF : facture suivie des pièces</SelectItem>
                        </SelectContent>
                    </Select>
                </div>

                <div className="space-y-1">
                    <Label>Annexes générées à l'émission</Label>
                    <label className="flex cursor-pointer items-start gap-2 text-sm">
                        <Checkbox className="mt-0.5" checked={recap} onCheckedChange={v => setRecap(v === true)} />
                        <span>Récapitulatif par site<span className="block text-xs text-muted-foreground">Par site et activité : forfait annuel de base et révisé, impact de la révision, HT et TTC de la période ; suivi du bon de commande en vigueur (montant, facturé par facture, reste).</span></span>
                    </label>
                    <label className="flex cursor-pointer items-start gap-2 text-sm">
                        <Checkbox className="mt-0.5" checked={fiche} onCheckedChange={v => setFiche(v === true)} />
                        <span>Fiche de révision des prix<span className="block text-xs text-muted-foreground">Formule, indices de base et retenus, calcul du coefficient, prix de base et révisés des lignes. Jointe aux factures dont une ligne est révisée.</span></span>
                    </label>
                </div>

                <div className="space-y-2">
                    <div className="flex items-center justify-between">
                        <Label>Annexes déposées</Label>
                        <BoutonDepotPiece contractId={contract.id} libelle="Ajouter une annexe" onDepose={p => setAnnexes(l => [...l, { ...p, mode: 'toujours' }])} />
                    </div>
                    {annexes.length === 0 && <p className="text-sm text-muted-foreground">Aucune annexe.</p>}
                    {annexes.map((a, i) => (
                        <div key={a.id} className="grid grid-cols-1 items-center gap-2 rounded-md border p-2 md:grid-cols-[minmax(0,1fr)_14rem_auto]">
                            <div className="min-w-0 space-y-1">
                                <LienPiece contractId={contract.id} piece={a} />
                                {a.utiliseePar && <p className="text-xs text-muted-foreground">Jointe à la facture {a.utiliseePar.numero}.</p>}
                            </div>
                            <div className="space-y-2">
                                <Select value={a.mode} onValueChange={v => maj(i, { mode: v as ModeAnnexe })} disabled={!!a.utiliseePar}>
                                    <SelectTrigger aria-label="Factures concernées"><SelectValue /></SelectTrigger>
                                    <SelectContent>
                                        {(Object.keys(LIBELLE_MODE) as ModeAnnexe[]).map(m => <SelectItem key={m} value={m}>{LIBELLE_MODE[m]}</SelectItem>)}
                                    </SelectContent>
                                </Select>
                                {a.mode === 'periode' && (
                                    <div className="grid grid-cols-2 gap-1">
                                        <Input type="date" aria-label="Du" value={a.du ?? ''} onChange={e => maj(i, { du: e.target.value || undefined })} />
                                        <Input type="date" aria-label="Au" value={a.au ?? ''} onChange={e => maj(i, { au: e.target.value || undefined })} />
                                    </div>
                                )}
                                {sites.length > 1 && (
                                    <Select value={a.siteId ?? 'tous'} onValueChange={v => maj(i, { siteId: v === 'tous' ? undefined : v })}>
                                        <SelectTrigger aria-label="Site"><SelectValue /></SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="tous">Tous les sites</SelectItem>
                                            {sites.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                                        </SelectContent>
                                    </Select>
                                )}
                            </div>
                            <Button type="button" variant="ghost" size="icon" aria-label="Retirer l'annexe" onClick={() => setAnnexes(l => l.filter((_, j) => j !== i))}>
                                <Trash2 className="h-4 w-4" />
                            </Button>
                        </div>
                    ))}
                    {periodeInvalide && <p className="text-sm text-destructive">Une fin de période précède son début.</p>}
                    {annexes.some(a => a.siteId) && <p className="text-xs text-muted-foreground">Une annexe réservée à un site n'est jointe qu'aux factures de ce site (« une facture par site »).</p>}
                </div>

                <div className="flex justify-end">
                    <Button onClick={enregistrer} disabled={!dirty || periodeInvalide || enCours}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</Button>
                </div>
            </CardContent>
        </Card>
    );
}
