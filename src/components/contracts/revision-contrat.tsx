'use client';

import { useMemo, useState } from 'react';
import { Pencil, TrendingUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { PastilleActivite } from '@/components/ui/pastilles';
import { useCollections, useData } from '@/context/data-context';
import { useToast } from '@/hooks/use-toast';
import { parseAnchor } from '@/lib/billing/revision';
import type { Activity, Contract, ContractRevision, ServiceInitialIndexValue } from '@/lib/types';
import { updateContract } from '@/services/firestore';

const AUCUNE = '__aucune__';
const nombre = (v: number) => v.toLocaleString('fr-FR', { maximumFractionDigits: 4 }).replace(/[  ]/g, ' ');
const mois = (p: string) => { const [a, m] = p.split('-'); return `${m}/${a}`; };
const anniversaire = (mmjj?: string) => (mmjj ? `${mmjj.slice(3)}/${mmjj.slice(0, 2)}` : '');

/**
 * Révision des prix du contrat, par activité : règle, indices de base choisis parmi les valeurs des indices paramétrés
 * (la valeur est reprise du paramétrage), date anniversaire et périodicité. Les prestations de l'activité qui n'ont pas
 * leur propre règle en héritent.
 */
export function RevisionContrat({ contract, activities, onChange }: { contract: Contract; activities: Activity[]; onChange: (revisions: ContractRevision[]) => void }) {
    const { revisionRules, indices, indexValues } = useData();
    const pret = useCollections('indexValues');
    const { toast } = useToast();
    const [edition, setEdition] = useState<{ activity: Activity; draft: ContractRevision; anniv: string } | null>(null);
    const [enCours, setEnCours] = useState(false);
    const revisions = contract.revisions ?? [];
    const valeursDe = useMemo(() => {
        const m = new Map<string, { id: string; period: string; value: number }[]>();
        for (const v of indexValues) m.set(v.indexId, [...(m.get(v.indexId) ?? []), v]);
        for (const l of m.values()) l.sort((a, b) => b.period.localeCompare(a.period));
        return m;
    }, [indexValues]);
    const code = (indexId: string) => indices.find(i => i.id === indexId)?.code ?? indexId;

    const ouvrir = (activity: Activity) => {
        const r = revisions.find(x => x.activityId === activity.id);
        setEdition({ activity, draft: r ? { ...r, initialIndexValues: [...r.initialIndexValues] } : { activityId: activity.id, revisionRuleId: '', initialIndexValues: [], revisionMonths: 12 }, anniv: anniversaire(r?.revisionAnchor) });
    };
    const regle = edition ? revisionRules.find(r => r.id === edition.draft.revisionRuleId) : undefined;
    const choisirRegle = (id: string) => setEdition(e => e && {
        ...e, draft: { ...e.draft, revisionRuleId: id === AUCUNE ? '' : id, initialIndexValues: id === AUCUNE ? [] : (revisionRules.find(r => r.id === id)?.indices ?? []).map(ri => e.draft.initialIndexValues.find(b => b.indexId === ri.indexId)).filter((b): b is ServiceInitialIndexValue => !!b) },
    });
    const choisirBase = (indexId: string, valueId: string) => setEdition(e => {
        if (!e) return e;
        const v = (valeursDe.get(indexId) ?? []).find(x => x.id === valueId);
        if (!v) return e;
        const autres = e.draft.initialIndexValues.filter(b => b.indexId !== indexId);
        return { ...e, draft: { ...e.draft, initialIndexValues: [...autres, { indexId, valueId: v.id, value: v.value, period: v.period }] } };
    });
    const anchor = edition?.anniv ? parseAnchor(edition.anniv) : null;
    const manquants = regle && regle.type !== 'FIXE' ? regle.indices.filter(ri => !edition!.draft.initialIndexValues.some(b => b.indexId === ri.indexId)) : [];
    const valide = !!edition && (!edition.draft.revisionRuleId || (!!regle && manquants.length === 0 && (!edition.anniv || !!anchor)));

    const enregistrer = async () => {
        if (!edition || !valide) return;
        const { revisionAnchor: _a, ...sansAnniv } = edition.draft;
        const r: ContractRevision = { ...sansAnniv, ...(anchor && { revisionAnchor: anchor }) };
        const suivantes = [...revisions.filter(x => x.activityId !== edition.activity.id), ...(r.revisionRuleId ? [r] : [])];
        setEnCours(true);
        try {
            await updateContract(contract.id, { revisions: suivantes });
            onChange(suivantes);
            setEdition(null);
            toast({ title: 'Révision enregistrée', description: `${edition.activity.code} : ${r.revisionRuleId ? 'les prestations sans règle propre en héritent' : 'prix ferme'} (prochaines factures).` });
        } catch (e) {
            toast({ title: 'Erreur', description: e instanceof Error ? e.message : 'Enregistrement impossible.', variant: 'destructive' });
        } finally { setEnCours(false); }
    };

    return (
        <section>
            <h3 className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground"><TrendingUp className="h-4 w-4" />Révision des prix</h3>
            {activities.length === 0 ? <p className="text-sm text-muted-foreground">Aucune activité sur le contrat.</p> : (
                <ul className="space-y-1.5 text-sm">
                    {activities.map(a => {
                        const r = revisions.find(x => x.activityId === a.id);
                        const rg = r ? revisionRules.find(x => x.id === r.revisionRuleId) : undefined;
                        return (
                            <li key={a.id} className="flex items-start gap-2">
                                <PastilleActivite code={a.code} type={a.type} />
                                <div className="min-w-0 flex-1">
                                    {r ? (
                                        <>
                                            <span className="font-medium">{rg?.code ?? 'Règle introuvable'}</span>
                                            <span className="text-muted-foreground">{rg?.name ? ` — ${rg.name}` : ''}</span>
                                            <div className="text-xs text-muted-foreground">
                                                {r.initialIndexValues.map(b => `${code(b.indexId)} ${mois(b.period)} = ${nombre(b.value)}`).join(' ; ') || 'indices de base à choisir'}
                                                {` · révision ${r.revisionAnchor ? `au ${anniversaire(r.revisionAnchor)}` : 'à la date anniversaire du contrat'}, tous les ${r.revisionMonths ?? 12} mois${r.revisionFromStart ? ', dès le début' : ''}`}
                                            </div>
                                        </>
                                    ) : <span className="text-muted-foreground">Prix ferme (sauf règle propre à une prestation)</span>}
                                </div>
                                <Button variant="ghost" size="sm" className="h-7 px-2" onClick={() => ouvrir(a)} aria-label={`Révision ${a.code}`}><Pencil className="h-3.5 w-3.5" /></Button>
                            </li>
                        );
                    })}
                </ul>
            )}

            <Dialog open={!!edition} onOpenChange={o => { if (!o) setEdition(null); }}>
                <DialogContent className="max-w-lg">
                    <DialogHeader>
                        <DialogTitle>Révision {edition?.activity.code}</DialogTitle>
                        <DialogDescription>Héritée par les prestations {edition?.activity.code} du contrat qui n&apos;ont pas leur propre règle. Les indices de base se choisissent parmi les valeurs paramétrées (Paramétrage › Indices).</DialogDescription>
                    </DialogHeader>
                    {edition && (
                        <div className="space-y-4">
                            <div className="space-y-1.5">
                                <Label>Règle de révision</Label>
                                <Select value={edition.draft.revisionRuleId || AUCUNE} onValueChange={choisirRegle}>
                                    <SelectTrigger><SelectValue /></SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value={AUCUNE}>Aucune : prix ferme</SelectItem>
                                        {revisionRules.map(r => <SelectItem key={r.id} value={r.id}>{r.code} — {r.name}</SelectItem>)}
                                    </SelectContent>
                                </Select>
                            </div>
                            {regle && regle.type !== 'FIXE' && (
                                <div className="space-y-1.5">
                                    <Label>Indices de base (I0)</Label>
                                    {!pret && <p className="text-xs text-muted-foreground">Chargement des valeurs des indices…</p>}
                                    {regle.indices.map(ri => {
                                        const valeurs = valeursDe.get(ri.indexId) ?? [];
                                        const choisi = edition.draft.initialIndexValues.find(b => b.indexId === ri.indexId);
                                        // Valeur saisie hors paramétrage (import ancien format) : affichée telle quelle.
                                        const horsListe = choisi && !valeurs.some(v => v.id === choisi.valueId);
                                        return (
                                            <div key={ri.indexId} className="grid grid-cols-[8rem_minmax(0,1fr)] items-center gap-2">
                                                <span className="truncate text-sm font-medium" title={indices.find(i => i.id === ri.indexId)?.label}>{code(ri.indexId)}</span>
                                                <Select value={choisi?.valueId && !horsListe ? choisi.valueId : ''} onValueChange={v => choisirBase(ri.indexId, v)} disabled={!valeurs.length}>
                                                    <SelectTrigger className="h-8"><SelectValue placeholder={horsListe ? `${mois(choisi!.period)} = ${nombre(choisi!.value)} (saisi)` : valeurs.length ? 'Mois de base…' : 'Aucune valeur paramétrée'} /></SelectTrigger>
                                                    <SelectContent>
                                                        {valeurs.map(v => <SelectItem key={v.id} value={v.id}>{mois(v.period)} : {nombre(v.value)}</SelectItem>)}
                                                    </SelectContent>
                                                </Select>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                            {edition.draft.revisionRuleId && (
                                <div className="grid grid-cols-2 gap-3">
                                    <div className="space-y-1.5">
                                        <Label htmlFor="rc-anniv">Date anniversaire (JJ/MM)</Label>
                                        <Input id="rc-anniv" placeholder="01/01" value={edition.anniv} onChange={e => setEdition(x => x && { ...x, anniv: e.target.value })} />
                                        {edition.anniv && !anchor && <p className="text-xs text-destructive">Date invalide.</p>}
                                        {!edition.anniv && <p className="text-xs text-muted-foreground">Vide : jour du début du contrat.</p>}
                                    </div>
                                    <div className="space-y-1.5">
                                        <Label>Révision tous les</Label>
                                        <Select value={String(edition.draft.revisionMonths ?? 12)} onValueChange={v => setEdition(x => x && { ...x, draft: { ...x.draft, revisionMonths: Number(v) } })}>
                                            <SelectTrigger><SelectValue /></SelectTrigger>
                                            <SelectContent>{[12, 6, 3, 1].map(n => <SelectItem key={n} value={String(n)}>{n} mois</SelectItem>)}</SelectContent>
                                        </Select>
                                    </div>
                                    <label className="col-span-2 flex items-center gap-2 text-sm">
                                        <Checkbox checked={!!edition.draft.revisionFromStart} onCheckedChange={v => setEdition(x => x && { ...x, draft: { ...x.draft, revisionFromStart: v === true } })} />
                                        Révisé dès le début du contrat (sinon : prix de base jusqu&apos;à la première date anniversaire)
                                    </label>
                                </div>
                            )}
                            {manquants.length > 0 && <p className="text-xs text-destructive">Indice(s) de base à choisir : {manquants.map(m => code(m.indexId)).join(', ')}.</p>}
                        </div>
                    )}
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setEdition(null)}>Annuler</Button>
                        <Button disabled={!valide || enCours} onClick={enregistrer}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </section>
    );
}
