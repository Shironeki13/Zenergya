'use client';

import { useMemo } from 'react';
import { Info } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useCollections, useData } from '@/context/data-context';
import { calendrierEnClair, formuleEnClair, indiceEnClair, parseAnchor, revisionAt, revisionConfig, revisionInForce } from '@/lib/billing/revision';
import type { RevisionRule, ServiceInitialIndexValue } from '@/lib/types';

/** Réglage de révision en cours de saisie (date anniversaire en JJ/MM, telle que tapée). */
export type ReglageSaisi = {
    revisionRuleId: string;
    initialIndexValues: ServiceInitialIndexValue[];
    revisionMonths: number;
    anniversaire: string;
    revisionFromStart: boolean;
};

export const reglageVide = (): ReglageSaisi => ({ revisionRuleId: '', initialIndexValues: [], revisionMonths: 12, anniversaire: '', revisionFromStart: false });

/** Saisie depuis un réglage enregistré (anniversaire « MM-JJ » → « JJ/MM »). */
export function versSaisie(r?: { revisionRuleId?: string; initialIndexValues?: ServiceInitialIndexValue[]; revisionMonths?: number; revisionAnchor?: string; revisionFromStart?: boolean } | null): ReglageSaisi {
    if (!r) return reglageVide();
    const md = r.revisionAnchor ? parseAnchor(r.revisionAnchor) : null;
    return { revisionRuleId: r.revisionRuleId ?? '', initialIndexValues: [...(r.initialIndexValues ?? [])], revisionMonths: r.revisionMonths ?? 12, anniversaire: md ? `${md.slice(3)}/${md.slice(0, 2)}` : '', revisionFromStart: !!r.revisionFromStart };
}

/** Ce qui manque pour enregistrer (vide : complet). */
export function manquesReglage(r: ReglageSaisi, rules: RevisionRule[], codeIndice: (id: string) => string): string[] {
    if (!r.revisionRuleId) return ['règle de révision'];
    const rule = rules.find(x => x.id === r.revisionRuleId);
    if (!rule) return ['règle de révision (introuvable)'];
    const m = rule.type === 'FIXE' ? [] : rule.indices.filter(ri => !r.initialIndexValues.some(b => b.indexId === ri.indexId)).map(ri => `indice de base ${codeIndice(ri.indexId)}`);
    if (r.anniversaire && !parseAnchor(r.anniversaire)) m.push('date anniversaire valide (JJ/MM)');
    return m;
}

/** Réglage à enregistrer (anniversaire « MM-JJ » ; seulement les indices de la règle). */
export function versEnregistrement(r: ReglageSaisi, rules: RevisionRule[]) {
    const rule = rules.find(x => x.id === r.revisionRuleId);
    const anchor = r.anniversaire ? parseAnchor(r.anniversaire) : null;
    return {
        revisionRuleId: r.revisionRuleId,
        initialIndexValues: rule ? r.initialIndexValues.filter(b => rule.indices.some(ri => ri.indexId === b.indexId)) : [],
        revisionMonths: r.revisionMonths,
        ...(anchor && { revisionAnchor: anchor }),
        revisionFromStart: r.revisionFromStart,
    };
}

const nombre = (v: number) => v.toLocaleString('fr-FR', { maximumFractionDigits: 4 }).replace(/[  ]/g, ' ');
const mois = (p: string) => { const [a, m] = p.split('-'); return `${m}/${a}`; };
const aujourdhui = () => new Date().toISOString().slice(0, 10);

/**
 * Saisie d'une révision, la même sur le contrat (par activité) et sur la prestation : règle, indices de base choisis
 * parmi les valeurs des indices paramétrés, calendrier ; avec la formule, l'indice retenu, le calendrier et le
 * coefficient du jour écrits en clair.
 */
export function ReglageRevision({ value, onChange, contractStart, activityId }: { value: ReglageSaisi; onChange: (r: ReglageSaisi) => void; contractStart?: string | null; activityId?: string }) {
    const { revisionRules, indices, indexValues } = useData();
    const pret = useCollections('indexValues');
    const regles = revisionRules.filter(r => !r.activityId || !activityId || r.activityId === activityId);
    const rule = revisionRules.find(r => r.id === value.revisionRuleId);
    const code = (id: string) => indices.find(i => i.id === id)?.code ?? id;
    const valeursDe = useMemo(() => {
        const m = new Map<string, { id: string; period: string; value: number }[]>();
        for (const v of indexValues) m.set(v.indexId, [...(m.get(v.indexId) ?? []), v]);
        for (const l of m.values()) l.sort((a, b) => b.period.localeCompare(a.period));
        return m;
    }, [indexValues]);
    const anchor = value.anniversaire ? parseAnchor(value.anniversaire) : null;

    // Coefficient du jour, par le même calcul que la facturation.
    const duJour = useMemo(() => {
        if (!rule || !contractStart || manquesReglage(value, revisionRules, code).length) return null;
        const config = revisionConfig({ ...value, revisionAnchor: anchor ?? undefined }, contractStart, revisionRules);
        if (!config || 'error' in config) return config && 'error' in config ? { texte: config.error } : null;
        const date = revisionInForce(config, aujourdhui());
        if (!date) return { texte: 'Aujourd\'hui : prix de base (avant la première révision).' };
        const r = revisionAt(config, date, indices, indexValues);
        return 'error' in r ? { texte: `Aujourd'hui : ${r.error}.`, erreur: true } : { texte: `Aujourd'hui : coefficient ${nombre(r.coefficient)} (révision du ${date.split('-').reverse().join('/')} : ${r.indices.map(i => `${i.code} ${i.periods.map(mois).join(', ')} = ${nombre(i.value)}`).join(' ; ')}).` };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [value, rule, contractStart, indices, indexValues, revisionRules]);

    const choisirRegle = (id: string) => {
        const r = revisionRules.find(x => x.id === id);
        onChange({ ...value, revisionRuleId: id, initialIndexValues: value.initialIndexValues.filter(b => r?.indices.some(ri => ri.indexId === b.indexId)) });
    };
    const choisirBase = (indexId: string, valueId: string) => {
        const v = (valeursDe.get(indexId) ?? []).find(x => x.id === valueId);
        if (v) onChange({ ...value, initialIndexValues: [...value.initialIndexValues.filter(b => b.indexId !== indexId), { indexId, valueId: v.id, value: v.value, period: v.period }] });
    };

    return (
        <div className="space-y-4">
            <div className="space-y-1.5">
                <Label>Règle de révision</Label>
                <Select value={value.revisionRuleId} onValueChange={choisirRegle}>
                    <SelectTrigger><SelectValue placeholder="Choisir une règle…" /></SelectTrigger>
                    <SelectContent>{regles.map(r => <SelectItem key={r.id} value={r.id}>{r.code} — {r.name}</SelectItem>)}</SelectContent>
                </Select>
            </div>

            {rule && (
                <div className="flex gap-2 rounded-md border bg-muted/30 p-3 text-sm">
                    <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                    <div className="space-y-1">
                        <p className="font-medium">{formuleEnClair(rule, indices)}</p>
                        {rule.type !== 'FIXE' && <p className="text-muted-foreground">{indiceEnClair(rule, anchor ?? contractStart?.slice(5))}</p>}
                        {rule.type !== 'FIXE' && <p className="text-muted-foreground">{calendrierEnClair({ revisionMonths: value.revisionMonths, revisionAnchor: anchor ?? undefined, revisionFromStart: value.revisionFromStart }, contractStart)}</p>}
                        {duJour && <p className={duJour.erreur ? 'text-destructive' : 'text-muted-foreground'}>{duJour.texte}</p>}
                    </div>
                </div>
            )}

            {rule && rule.type !== 'FIXE' && (
                <div className="space-y-1.5">
                    <Label>Indices de base (valeur de départ, souvent celle du mois d&apos;établissement des prix)</Label>
                    {!pret && <p className="text-xs text-muted-foreground">Chargement des valeurs des indices…</p>}
                    {rule.indices.map(ri => {
                        const valeurs = valeursDe.get(ri.indexId) ?? [];
                        const choisi = value.initialIndexValues.find(b => b.indexId === ri.indexId);
                        const idChoisi = choisi?.valueId && valeurs.some(v => v.id === choisi.valueId) ? choisi.valueId
                            : valeurs.find(v => choisi && v.period === choisi.period && v.value === choisi.value)?.id ?? '';
                        return (
                            <div key={ri.indexId} className="grid grid-cols-[8rem_minmax(0,1fr)] items-center gap-2">
                                <span className="truncate text-sm font-medium" title={indices.find(i => i.id === ri.indexId)?.label}>{code(ri.indexId)}₀</span>
                                <Select value={idChoisi} onValueChange={v => choisirBase(ri.indexId, v)} disabled={!valeurs.length}>
                                    <SelectTrigger className="h-8">
                                        <SelectValue placeholder={choisi && !idChoisi ? `${mois(choisi.period)} = ${nombre(choisi.value)} (valeur saisie)` : valeurs.length ? 'Mois de base…' : 'Aucune valeur paramétrée'} />
                                    </SelectTrigger>
                                    <SelectContent>{valeurs.map(v => <SelectItem key={v.id} value={v.id}>{mois(v.period)} : {nombre(v.value)}</SelectItem>)}</SelectContent>
                                </Select>
                            </div>
                        );
                    })}
                </div>
            )}

            {rule && rule.type !== 'FIXE' && (
                <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                        <Label htmlFor="rr-anniv">Date anniversaire (JJ/MM)</Label>
                        <Input id="rr-anniv" placeholder={contractStart ? `${contractStart.slice(8, 10)}/${contractStart.slice(5, 7)} (début du contrat)` : 'début du contrat'} value={value.anniversaire} onChange={e => onChange({ ...value, anniversaire: e.target.value })} />
                        {value.anniversaire && !anchor && <p className="text-xs text-destructive">Date invalide (JJ/MM).</p>}
                    </div>
                    <div className="space-y-1.5">
                        <Label>Révision tous les</Label>
                        <Select value={String(value.revisionMonths)} onValueChange={v => onChange({ ...value, revisionMonths: Number(v) })}>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>{[12, 6, 3, 1].map(n => <SelectItem key={n} value={String(n)}>{n === 1 ? 'mois' : `${n} mois`}</SelectItem>)}</SelectContent>
                        </Select>
                    </div>
                    <label className="col-span-2 flex items-center gap-2 text-sm">
                        <Checkbox checked={value.revisionFromStart} onCheckedChange={v => onChange({ ...value, revisionFromStart: v === true })} />
                        Révisé dès le début du contrat (sinon : prix de base jusqu&apos;à la première date anniversaire)
                    </label>
                </div>
            )}
        </div>
    );
}
