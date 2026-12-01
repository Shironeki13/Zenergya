'use client';

import { useState } from 'react';
import { Pencil, TrendingUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { PastilleActivite } from '@/components/ui/pastilles';
import { ReglageRevision, manquesReglage, versEnregistrement, versSaisie, type ReglageSaisi } from '@/components/revisions/reglage-revision';
import { useData } from '@/context/data-context';
import { useToast } from '@/hooks/use-toast';
import { calendrierEnClair, formuleEnClair } from '@/lib/billing/revision';
import { toDay } from '@/lib/services/site-amounts';
import type { Activity, Contract, ContractRevision } from '@/lib/types';
import { updateContract } from '@/services/firestore';

const nombre = (v: number) => v.toLocaleString('fr-FR', { maximumFractionDigits: 4 }).replace(/[  ]/g, ' ');
const mois = (p: string) => { const [a, m] = p.split('-'); return `${m}/${a}`; };

/**
 * Révision des prix du contrat, par activité : héritée par les prestations de l'activité (sauf celles qui ont leur
 * propre révision ou sont à prix ferme). Saisie commune avec la prestation (components/revisions/reglage-revision).
 */
export function RevisionContrat({ contract, activities, onChange }: { contract: Contract; activities: Activity[]; onChange: (revisions: ContractRevision[]) => void }) {
    const { revisionRules, indices } = useData();
    const { toast } = useToast();
    const [edition, setEdition] = useState<{ activity: Activity; revise: boolean; reglage: ReglageSaisi } | null>(null);
    const [enCours, setEnCours] = useState(false);
    const revisions = contract.revisions ?? [];
    const contractStart = toDay(contract.startDate);
    const code = (id: string) => indices.find(i => i.id === id)?.code ?? id;
    const manques = edition?.revise ? manquesReglage(edition.reglage, revisionRules, code) : [];

    const enregistrer = async () => {
        if (!edition || manques.length) return;
        const r: ContractRevision | null = edition.revise ? { activityId: edition.activity.id, ...versEnregistrement(edition.reglage, revisionRules) } : null;
        const suivantes = [...revisions.filter(x => x.activityId !== edition.activity.id), ...(r ? [r] : [])];
        setEnCours(true);
        try {
            await updateContract(contract.id, { revisions: suivantes });
            onChange(suivantes);
            setEdition(null);
            toast({ title: 'Révision enregistrée', description: `${edition.activity.code} : ${r ? 'appliquée aux prestations qui suivent la révision du contrat' : 'prix ferme'} (prochaines factures).` });
        } catch (e) {
            toast({ title: 'Erreur', description: e instanceof Error ? e.message : 'Enregistrement impossible.', variant: 'destructive' });
        } finally { setEnCours(false); }
    };

    return (
        <section>
            <h3 className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground"><TrendingUp className="h-4 w-4" />Révision des prix</h3>
            {activities.length === 0 ? <p className="text-sm text-muted-foreground">Aucune activité sur le contrat.</p> : (
                <ul className="space-y-2 text-sm">
                    {activities.map(a => {
                        const r = revisions.find(x => x.activityId === a.id);
                        const rg = r ? revisionRules.find(x => x.id === r.revisionRuleId) : undefined;
                        return (
                            <li key={a.id} className="flex items-start gap-2">
                                <PastilleActivite code={a.code} type={a.type} />
                                <div className="min-w-0 flex-1">
                                    {r ? (
                                        <>
                                            <span className="font-medium">{rg ? formuleEnClair(rg, indices) : 'Règle introuvable'}</span>
                                            <div className="text-xs text-muted-foreground">
                                                {rg?.code} · base {r.initialIndexValues.map(b => `${code(b.indexId)} ${mois(b.period)} = ${nombre(b.value)}`).join(' ; ') || 'à choisir'}
                                                {' · '}{calendrierEnClair(r, contractStart)}
                                            </div>
                                        </>
                                    ) : <span className="text-muted-foreground">Prix ferme</span>}
                                </div>
                                <Button variant="ghost" size="sm" className="h-7 px-2" onClick={() => setEdition({ activity: a, revise: !!r, reglage: versSaisie(r) })} aria-label={`Révision ${a.code}`}><Pencil className="h-3.5 w-3.5" /></Button>
                            </li>
                        );
                    })}
                </ul>
            )}

            <Dialog open={!!edition} onOpenChange={o => { if (!o) setEdition(null); }}>
                <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle>Révision des prix — {edition?.activity.code}</DialogTitle>
                        <DialogDescription>S&apos;applique à toutes les prestations {edition?.activity.code} du contrat, sauf celles réglées autrement sur leur fiche (révision propre ou prix ferme).</DialogDescription>
                    </DialogHeader>
                    {edition && (
                        <div className="space-y-4">
                            <RadioGroup value={edition.revise ? 'revise' : 'ferme'} onValueChange={v => setEdition({ ...edition, revise: v === 'revise' })} className="grid grid-cols-2 gap-2">
                                <Label className="flex cursor-pointer items-center gap-2 rounded-md border p-2 text-sm font-normal"><RadioGroupItem value="revise" />Prix révisé</Label>
                                <Label className="flex cursor-pointer items-center gap-2 rounded-md border p-2 text-sm font-normal"><RadioGroupItem value="ferme" />Prix ferme</Label>
                            </RadioGroup>
                            {edition.revise && <ReglageRevision value={edition.reglage} onChange={reglage => setEdition({ ...edition, reglage })} contractStart={contractStart} activityId={edition.activity.id} />}
                            {manques.length > 0 && <p className="text-xs text-destructive">À compléter : {manques.join(', ')}.</p>}
                        </div>
                    )}
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setEdition(null)}>Annuler</Button>
                        <Button disabled={manques.length > 0 || enCours} onClick={enregistrer}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </section>
    );
}
