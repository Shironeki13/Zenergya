'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ficheSerieInseeAction } from '@/lib/indices/actions';
import { CATALOGUE, type CleCatalogue, type RepriseIndice } from '@/lib/indices/reprise';
import type { FicheSerieInsee } from '@/services/indices-sources-admin';

/**
 * Réglage de la reprise automatique d'un indice (fiche de l'indice) : saisie manuelle, ou lecture d'une série INSEE
 * (idbank, testée avant l'enregistrement) ou d'une source du catalogue. Masqué pour les indices calculés.
 */
export function RepriseIndiceChamps({ valeur, onChange, historique }: { valeur: RepriseIndice; onChange: (r: RepriseIndice) => void; historique?: boolean }) {
    const [fiche, setFiche] = useState<FicheSerieInsee | null>(null);
    const [erreur, setErreur] = useState<string | null>(null);
    const [test, setTest] = useState(false);
    const source = valeur.source;
    const typeSource = !source ? '' : source.type === 'insee' ? 'insee' : source.cle;

    const tester = async (idbank: string) => {
        setTest(true); setErreur(null); setFiche(null);
        const r = await ficheSerieInseeAction(idbank);
        setTest(false);
        if (!r.success) { setErreur(r.error); return; }
        setFiche(r.data);
        // Famille (rattachement au flux RSS des publications) et titre retenus ; série arrêtée cochée d'office.
        onChange({ ...valeur, source: { type: 'insee', idbank: r.data.idbank, ...(r.data.idFamille && { idFamille: r.data.idFamille }), ...(r.data.titre && { titre: r.data.titre }) }, ...(r.data.arretee && { arretee: true }) });
    };

    return (
        <div className="space-y-3 rounded-md border p-3" data-reprise>
            <div className="flex items-center justify-between gap-3">
                <Label className="font-semibold">Reprise automatique</Label>
                <Select value={valeur.mode} onValueChange={(m: 'auto' | 'manuelle') => onChange(m === 'manuelle' ? { mode: 'manuelle' } : { ...valeur, mode: 'auto' })}>
                    <SelectTrigger className="w-56" aria-label="Mode de reprise"><SelectValue /></SelectTrigger>
                    <SelectContent>
                        <SelectItem value="manuelle">Manuelle (saisie ou import)</SelectItem>
                        <SelectItem value="auto">Automatique</SelectItem>
                    </SelectContent>
                </Select>
            </div>
            {historique && <p className="text-xs text-muted-foreground">Réglage par défaut (indice repris avant le paramétrage) : enregistrer la fiche pour le garder.</p>}
            {valeur.mode === 'auto' && (
                <>
                    <div className="grid grid-cols-4 items-center gap-3">
                        <Label className="text-right">Source</Label>
                        <Select value={typeSource} onValueChange={v => { setFiche(null); setErreur(null); onChange({ ...valeur, source: v === 'insee' ? { type: 'insee', idbank: '' } : { type: 'catalogue', cle: v as CleCatalogue } }); }}>
                            <SelectTrigger className="col-span-3" aria-label="Source"><SelectValue placeholder="Choisir…" /></SelectTrigger>
                            <SelectContent>
                                <SelectItem value="insee">Série INSEE (idbank)</SelectItem>
                                {(Object.keys(CATALOGUE) as CleCatalogue[]).map(k => <SelectItem key={k} value={k}>{CATALOGUE[k].libelle}</SelectItem>)}
                            </SelectContent>
                        </Select>
                    </div>
                    {source?.type === 'insee' && (
                        <div className="grid grid-cols-4 items-start gap-3">
                            <Label className="pt-2 text-right">idbank</Label>
                            <div className="col-span-3 space-y-2">
                                <div className="flex gap-2">
                                    <Input value={source.idbank} placeholder="ex. 001710973" inputMode="numeric" maxLength={9} aria-label="idbank"
                                        onChange={e => { setFiche(null); onChange({ ...valeur, source: { type: 'insee', idbank: e.target.value.trim() } }); }} />
                                    <Button type="button" variant="outline" disabled={test || !/^\d{9}$/.test(source.idbank)} onClick={() => tester(source.idbank)}>{test ? '…' : 'Tester'}</Button>
                                </div>
                                {!fiche && source.titre && <p className="text-xs text-muted-foreground">{source.titre}</p>}
                                {erreur && <p className="text-xs text-destructive">{erreur}</p>}
                                {fiche && (
                                    <div className="space-y-1 rounded bg-muted/50 p-2 text-xs" data-fiche-serie>
                                        <p className="font-medium">{fiche.titre}</p>
                                        {fiche.famille && <p className="text-muted-foreground">Famille : {fiche.famille}{fiche.idFamille ? ` (${fiche.idFamille})` : ''}</p>}
                                        {fiche.miseAJour && <p className="text-muted-foreground">Dernière mise à jour : {fiche.miseAJour}</p>}
                                        {fiche.derniere && <p>Dernière valeur : <strong>{fiche.derniere.value}</strong> ({fiche.derniere.period}){fiche.derniere.publieLe ? ` — publiée le ${fiche.derniere.publieLe.slice(0, 10)}` : ''}</p>}
                                        {fiche.arretee && (
                                            <p className="text-amber-700">
                                                Série arrêtée{fiche.suite ? ` : suite ${fiche.suite.idbank} — ${fiche.suite.titre}` : ''}.
                                                {fiche.suite && <Button type="button" variant="link" className="h-auto p-0 pl-1 text-xs" onClick={() => { onChange({ ...valeur, source: { type: 'insee', idbank: fiche.suite!.idbank }, arretee: false }); tester(fiche.suite!.idbank); }}>Utiliser la série qui prend la suite</Button>}
                                            </p>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                    <label className="flex items-center gap-2 text-sm">
                        <Checkbox checked={!!valeur.arretee} onCheckedChange={c => onChange({ ...valeur, arretee: c === true })} />
                        Série arrêtée (gardée pour l&apos;historique, sans alerte de retard)
                    </label>
                    <p className="text-xs text-muted-foreground">Les valeurs reprises restent modifiables : une valeur corrigée à la main n&apos;est plus remplacée par la source.</p>
                </>
            )}
        </div>
    );
}
