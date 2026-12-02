'use client';

import { Fragment, useCallback, useEffect, useState } from 'react';
import { Loader2, Pencil, RefreshCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { usePrompt } from '@/components/confirm-provider';
import { useData } from '@/context/data-context';
import { useToast } from '@/hooks/use-toast';
import { LIBELLE_ORIGINE, type AnalytiqueEffective, type NiveauAnalytique } from '@/lib/analytique';
import { getAnalytiqueClientAction, getAnalytiqueContratAction, reaffecterAnalytiqueAction, setAnalytiqueExterneAction, setAnalytiqueParSiteAction } from '@/lib/analytique-actions';
import type { AnalytiqueContrat } from '@/services/analytique-admin';

/**
 * Analytique d'un client ou d'un contrat : un code par niveau (client, contrat, prestation = activité du contrat et, en
 * option, site sous la prestation), code Zenergya ou code externe saisi (ex. eOTP SAP). Chaque ligne de facture garde
 * les codes de ses niveaux à son émission.
 */

function Ligne({ libelle, sous, e, onExterne, retrait }: { libelle: string; sous?: string; e: AnalytiqueEffective; onExterne: () => void; retrait?: boolean }) {
    return (
        <tr className={retrait ? 'align-top' : 'border-t align-top'}>
            <td className={retrait ? 'py-1 pl-6 pr-3' : 'py-2 pr-3'}>
                <div className="text-sm font-medium">{libelle}</div>
                {sous && <div className="text-xs text-muted-foreground">{sous}</div>}
            </td>
            <td className="py-2 pr-3">
                {e.code ? <span className="break-all font-mono text-sm">{e.code}</span> : <span className="text-xs text-muted-foreground">{e.manque.join(', ')}</span>}
                {e.externe && e.genere && <div className="font-mono text-[11px] text-muted-foreground" title="Code Zenergya">{e.genere}</div>}
            </td>
            <td className="py-2 pr-3">
                <Badge variant={e.origine === 'aucun' ? 'outline' : e.origine === 'genere' ? 'secondary' : 'outline'} className="whitespace-nowrap font-normal">
                    {e.origine === 'genere' ? 'Zenergya' : e.origine === 'externe' ? 'Externe' : 'À venir'}
                </Badge>
            </td>
            <td className="py-2 text-right">
                <Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-xs" onClick={onExterne} title={LIBELLE_ORIGINE[e.origine]}>
                    <Pencil className="h-3.5 w-3.5" />Code externe
                </Button>
            </td>
        </tr>
    );
}

export function AnalytiqueCard({ contractId, clientId, sites }: { contractId?: string; clientId?: string; sites?: Record<string, string> }) {
    const { toast } = useToast();
    const { isAdmin } = useData();
    const demander = usePrompt();
    const [contrat, setContrat] = useState<AnalytiqueContrat | null>(null);
    const [client, setClient] = useState<AnalytiqueEffective | null>(null);
    const [erreur, setErreur] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    const charger = useCallback(async () => {
        if (contractId) {
            const r = await getAnalytiqueContratAction(contractId);
            if (r.success) { setContrat(r.data); setClient(r.data.client); setErreur(null); } else setErreur(r.error);
        } else if (clientId) {
            const r = await getAnalytiqueClientAction(clientId);
            if (r.success) { setClient(r.data.analytique); setErreur(null); } else setErreur(r.error);
        }
    }, [contractId, clientId]);
    useEffect(() => { charger(); }, [charger]);

    const externe = async (niveau: NiveauAnalytique, id: string, libelle: string, e: AnalytiqueEffective, activityId?: string) => {
        const actuel = e.externe ?? '';
        const v = await demander({
            title: `Code analytique externe — ${libelle}`,
            description: `Code de votre outil comptable pour ce niveau seulement : il remplace le code Zenergya${e.genere ? ` (${e.genere})` : ''}. Vide : retour au code Zenergya. Les factures déjà émises gardent leurs codes.`,
            label: 'Code externe', defaultValue: actuel, placeholder: 'ex. 68W2/V080912-1-001', confirmLabel: 'Enregistrer',
        });
        if (v === null || v.trim() === actuel) return;
        setBusy(true);
        const r = await setAnalytiqueExterneAction(niveau, id, v, activityId);
        setBusy(false);
        if (!r.success) { toast({ title: 'Code externe refusé', description: r.error, variant: 'destructive' }); return; }
        toast({ title: v.trim() ? 'Code externe enregistré' : 'Code externe retiré' });
        await charger();
    };

    const parSite = async (actif: boolean) => {
        if (!contractId) return;
        setBusy(true);
        const r = await setAnalytiqueParSiteAction(contractId, actif);
        setBusy(false);
        if (!r.success) { toast({ title: 'Modification impossible', description: r.error, variant: 'destructive' }); return; }
        toast({ title: actif ? 'Analytique par site activée' : 'Analytique par site retirée', description: 'Pour les prochaines factures.' });
        await charger();
    };

    const reaffecter = async () => {
        if (!contractId) return;
        const motif = await demander({
            title: 'Réaffecter les axes du contrat',
            description: 'Les ventes du contrat suivent désormais la société, l\'agence et le secteur actuels du client (les codes ne changent pas). Les factures déjà émises gardent leurs axes.',
            label: 'Motif', placeholder: 'ex. client passé au secteur Lyon Sud le 01/01/2027', required: true, multiline: true, confirmLabel: 'Réaffecter',
        });
        if (!motif) return;
        setBusy(true);
        const r = await reaffecterAnalytiqueAction(contractId, motif);
        setBusy(false);
        if (!r.success) { toast({ title: 'Réaffectation impossible', description: r.error, variant: 'destructive' }); return; }
        toast({ title: 'Axes réaffectés' });
        await charger();
    };

    const axes = contrat ? [contrat.axes.societe, contrat.axes.agence, contrat.axes.secteur].filter(Boolean).join(' › ') : '';
    return (
        <Card>
            <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <CardTitle className="text-base">Analytique</CardTitle>
                        <CardDescription>
                            Un code par niveau : client, contrat, prestation (une par activité, commune aux sites){contrat?.parSite ? ', site sous chaque prestation' : ''}. Chaque ligne de facture garde ses codes
                            {axes ? <> et ses axes ({axes})</> : null}.
                        </CardDescription>
                    </div>
                    {contractId && isAdmin && <Button variant="outline" size="sm" className="shrink-0 gap-1" disabled={busy} onClick={reaffecter}><RefreshCw className="h-3.5 w-3.5" />Réaffecter</Button>}
                </div>
            </CardHeader>
            <CardContent>
                {erreur ? <p className="text-sm text-destructive">{erreur}</p> : !client ? <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /> : (
                    <>
                        {contrat && (
                            <label className="mb-3 flex items-center gap-2 text-sm">
                                <Switch checked={contrat.parSite} disabled={busy} onCheckedChange={parSite} />
                                Descendre au niveau site <span className="text-xs text-muted-foreground">(un code par site sous chaque prestation, sur les lignes de facture)</span>
                            </label>
                        )}
                        <table className="w-full">
                            <thead><tr className="text-left text-xs text-muted-foreground"><th className="pb-1 font-normal">Niveau</th><th className="pb-1 font-normal">Code</th><th className="pb-1 font-normal">Origine</th><th /></tr></thead>
                            <tbody>
                                <Ligne libelle="Client" e={client} onExterne={() => externe('client', contrat?.clientId ?? clientId!, 'client', client)} />
                                {contrat && <Ligne libelle="Contrat" e={contrat.contrat} onExterne={() => externe('contrat', contrat.contractId, 'contrat', contrat.contrat)} />}
                                {contrat?.prestations.map(p => (
                                    <Fragment key={p.activityId}>
                                        <Ligne libelle={`Prestation ${p.activityCode}`} sous={`${p.activityLabel} — ${p.sites.length} site${p.sites.length > 1 ? 's' : ''}`} e={p.analytique}
                                            onExterne={() => externe('prestation', contrat.contractId, `prestation ${p.activityCode}`, p.analytique, p.activityId)} />
                                        {contrat.parSite && p.sites.map(s => (
                                            <Ligne key={s.serviceId} retrait libelle={s.nom || 'Site'} e={s.analytique} onExterne={() => externe('site', s.serviceId, `${p.activityCode} — ${s.nom}`, s.analytique)} />
                                        ))}
                                    </Fragment>
                                ))}
                            </tbody>
                        </table>
                    </>
                )}
                {contrat && contrat.historique.length > 0 && (
                    <div className="mt-3 border-t pt-2 text-xs text-muted-foreground">
                        <p className="font-medium">Anciens rattachements du contrat</p>
                        {contrat.historique.map((h, i) => <p key={i}><span className="font-mono">{h.code}</span> jusqu&apos;au {new Date(h.jusquAu).toLocaleDateString('fr-FR')} — {h.motif} ({h.par})</p>)}
                    </div>
                )}
            </CardContent>
        </Card>
    );
}
