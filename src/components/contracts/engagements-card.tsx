'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ChevronDown, FileSignature, Plus, Trash2 } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { updateContract } from '@/services/firestore';
import { normaliserEngagements, recouvrements } from '@/lib/billing/engagements';
import { BoutonDepotPiece, LienPiece } from '@/components/contracts/pieces-jointes-factures';
import type { ChorusLegalCommitment, Contract, ContractChorusSettings } from '@/lib/types';

/** Choix des sites couverts par un engagement (aucun coché : tous les sites). */
function ChoixSites({ sites, valeur, onChange }: { sites: { id: string; name: string }[]; valeur: string[]; onChange: (v: string[]) => void }) {
    const libelle = !valeur.length ? 'Tous les sites' : valeur.length === 1 ? (sites.find(s => s.id === valeur[0])?.name ?? '1 site') : `${valeur.length} sites`;
    return (
        <Popover>
            <PopoverTrigger asChild>
                <Button type="button" variant="outline" className="w-full justify-between font-normal" aria-label="Sites couverts">
                    <span className="truncate">{libelle}</span><ChevronDown className="ml-1 h-4 w-4 shrink-0 opacity-60" />
                </Button>
            </PopoverTrigger>
            <PopoverContent className="w-72 p-2" align="start">
                <label className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-muted">
                    <Checkbox checked={!valeur.length} onCheckedChange={() => onChange([])} />Tous les sites
                </label>
                <div className="max-h-64 overflow-y-auto">
                    {sites.map(s => (
                        <label key={s.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-muted">
                            <Checkbox checked={valeur.includes(s.id)} onCheckedChange={v => onChange(v === true ? [...valeur, s.id] : valeur.filter(x => x !== s.id))} />
                            <span className="truncate">{s.name}</span>
                        </label>
                    ))}
                </div>
            </PopoverContent>
        </Popover>
    );
}

/**
 * Bons de commande / engagements juridiques du contrat : n° d'engagement, n° de commande, imputation budgétaire,
 * période, sites couverts et PDF du bon de commande. Repris par Chorus Pro (engagement déposé), les pièces jointes
 * (bon de commande joint) et le récapitulatif par site. Un engagement propre à un site prime sur celui de tous les sites.
 */
export function EngagementsCard({ contract, sites, onSaved }: { contract: Contract; sites: { id: string; name: string }[]; onSaved: () => void }) {
    const { toast } = useToast();
    const [liste, setListe] = useState<ChorusLegalCommitment[]>(contract.chorus?.legalCommitments ?? []);
    const [enCours, setEnCours] = useState(false);
    useEffect(() => { setListe(contract.chorus?.legalCommitments ?? []); }, [contract.chorus?.legalCommitments]);

    const maj = (i: number, patch: Partial<ChorusLegalCommitment>) => setListe(l => l.map((c, j) => (j === i ? { ...c, ...patch } : c)));
    const dirty = JSON.stringify(normaliserEngagements(liste)) !== JSON.stringify(normaliserEngagements(contract.chorus?.legalCommitments ?? []));
    const periodeInvalide = liste.some(c => c.endDate && c.startDate && c.endDate < c.startDate);
    const incomplet = liste.some(c => !c.number?.trim() || !c.startDate);
    const nomSite = (id: string) => sites.find(s => s.id === id)?.name ?? id;

    const enregistrer = async () => {
        setEnCours(true);
        try {
            const { legalCommitments: _, ...reste } = contract.chorus ?? {};
            const engagements = normaliserEngagements(liste);
            const chorus: ContractChorusSettings = { ...reste, ...(engagements.length && { legalCommitments: engagements }) };
            await updateContract(contract.id, { chorus });
            toast({ title: 'Enregistré', description: 'Bons de commande / engagements mis à jour.' });
            onSaved();
        } catch (e) {
            toast({ title: 'Erreur', description: (e as Error).message || 'Enregistrement impossible.', variant: 'destructive' });
        } finally {
            setEnCours(false);
        }
    };

    return (
        <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
                <div className="space-y-1.5">
                    <CardTitle className="flex items-center gap-2 text-base"><FileSignature className="h-4 w-4" /> Bons de commande / engagements</CardTitle>
                    <CardDescription>
                        Engagement retenu pour une facture : celui en vigueur à sa date, propre à son site s'il existe, sinon celui de tous les sites.
                        Repris sur Chorus Pro, dans le récapitulatif par site, et le bon de commande déposé est joint aux factures de sa période.
                    </CardDescription>
                </div>
                <Button type="button" variant="outline" size="sm" onClick={() => setListe(l => [...l, { number: '', startDate: '' }])}>
                    <Plus className="mr-1 h-4 w-4" /> Ajouter
                </Button>
            </CardHeader>
            <CardContent className="space-y-3">
                {liste.length === 0 && <p className="text-sm text-muted-foreground">Aucun : le numéro d'engagement de la fiche client est utilisé pour Chorus Pro.</p>}
                {liste.length > 0 && (
                    <div className="hidden gap-2 px-2 text-xs font-medium text-muted-foreground lg:grid lg:grid-cols-[1fr_1fr_7rem_9rem_9rem_12rem_auto_auto]">
                        <span>N° d'engagement</span><span>N° de commande</span><span>IB (fonction)</span><span>Début</span><span>Fin (incluse)</span><span>Sites</span><span /><span />
                    </div>
                )}
                {liste.map((c, i) => (
                    <div key={i} className="space-y-1 rounded-md border p-2">
                        <div className="grid grid-cols-1 items-center gap-2 lg:grid-cols-[1fr_1fr_7rem_9rem_9rem_12rem_auto_auto]">
                            <Input aria-label="Numéro d'engagement" placeholder="N° d'engagement" value={c.number} onChange={e => maj(i, { number: e.target.value })} />
                            <Input aria-label="Numéro de commande" placeholder="N° de commande" value={c.orderNumber ?? ''} onChange={e => maj(i, { orderNumber: e.target.value })} />
                            <Input aria-label="Imputation budgétaire" placeholder="IB" value={c.budgetLine ?? ''} onChange={e => maj(i, { budgetLine: e.target.value })} />
                            <Input aria-label="Début" type="date" value={c.startDate} onChange={e => maj(i, { startDate: e.target.value })} />
                            <Input aria-label="Fin (incluse)" type="date" value={c.endDate ?? ''} onChange={e => maj(i, { endDate: e.target.value || undefined })} />
                            <ChoixSites sites={sites} valeur={c.siteIds ?? []} onChange={v => maj(i, { siteIds: v.length ? v : undefined })} />
                            <BoutonDepotPiece contractId={contract.id} taille="icon"
                                libelle={c.piece ? 'Remplacer le bon de commande' : 'Déposer le bon de commande (joint aux factures de la période)'}
                                onDepose={p => maj(i, { piece: p })} />
                            <Button type="button" variant="ghost" size="icon" aria-label="Supprimer l'engagement" onClick={() => setListe(l => l.filter((_, j) => j !== i))}>
                                <Trash2 className="h-4 w-4" />
                            </Button>
                        </div>
                        {c.piece && (
                            <div className="flex items-center gap-2 pl-1 text-sm">
                                <span className="text-muted-foreground">Bon de commande :</span>
                                <LienPiece contractId={contract.id} piece={c.piece} />
                                <Button type="button" variant="ghost" size="sm" className="h-6 px-2" onClick={() => maj(i, { piece: undefined })}>Retirer</Button>
                            </div>
                        )}
                    </div>
                ))}
                {periodeInvalide && <p className="text-sm text-destructive">Une fin de période précède son début.</p>}
                {incomplet && <p className="text-sm text-amber-600">Les lignes sans numéro d'engagement ou sans date de début ne seront pas enregistrées.</p>}
                {recouvrements(liste, nomSite).map(m => <p key={m} className="text-sm text-amber-600">• {m}</p>)}
                <div className="flex justify-end">
                    <Button onClick={enregistrer} disabled={!dirty || periodeInvalide || enCours}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</Button>
                </div>
            </CardContent>
        </Card>
    );
}
