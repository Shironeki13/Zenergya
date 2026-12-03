'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { updateContract } from '@/services/firestore';
import { CHORUS_FRAMEWORK_INFO, chorusNeedsValidator, type EInvoicingResolution } from '@/lib/einvoicing';
import { normaliserEngagements } from '@/lib/billing/engagements';
import { CHORUS_FRAMEWORKS, type ChorusFramework, type ChorusLegalCommitment, type Contract, type ContractChorusSettings } from '@/lib/types';

type Draft = {
    framework: ChorusFramework;
    validatorSiret: string;
    validatorServiceCode: string;
    serviceCode: string;
    marketNumber: string;
    legalCommitments: ChorusLegalCommitment[];
};

const toDraft = (s?: ContractChorusSettings): Draft => ({
    framework: s?.framework ?? 'A1',
    validatorSiret: s?.validatorSiret ?? '',
    validatorServiceCode: s?.validatorServiceCode ?? '',
    serviceCode: s?.serviceCode ?? '',
    marketNumber: s?.marketNumber ?? '',
    legalCommitments: s?.legalCommitments ?? [],
});

/** Paramètres à enregistrer : sans champ vide ni `undefined` (refusé par Firestore dans un objet imbriqué). */
export function toChorusSettings(d: Draft): ContractChorusSettings {
    const s: ContractChorusSettings = { framework: d.framework };
    if (chorusNeedsValidator(d.framework)) {
        if (d.validatorSiret.trim()) s.validatorSiret = d.validatorSiret.replace(/\s/g, '');
        if (d.validatorServiceCode.trim()) s.validatorServiceCode = d.validatorServiceCode.trim();
    }
    if (d.serviceCode.trim()) s.serviceCode = d.serviceCode.trim();
    if (d.marketNumber.trim()) s.marketNumber = d.marketNumber.trim();
    // Engagements : saisis dans l'onglet Factures du contrat (carte « Bons de commande / engagements »), conservés ici.
    const commitments = normaliserEngagements(d.legalCommitments);
    if (commitments.length) s.legalCommitments = commitments;
    return s;
}

/**
 * Chorus Pro au niveau du contrat : cadre de facturation, valideur (A9 / A12), code service,
 * numéro de marché. Prioritaires sur la fiche client. Les engagements juridiques se saisissent dans l'onglet Factures.
 */
export function ContractChorusPanel({ contract, resolution, onSaved, onDraftChange }: {
    contract: Contract;
    resolution: EInvoicingResolution;
    onSaved: () => void;
    /** Pour l'aperçu de la carte : paramètres en cours de saisie. */
    onDraftChange: (settings: ContractChorusSettings) => void;
}) {
    const { toast } = useToast();
    const [draft, setDraft] = useState<Draft>(() => toDraft(contract.chorus));
    const [isSaving, setIsSaving] = useState(false);

    useEffect(() => { setDraft(toDraft(contract.chorus)); }, [contract.chorus]);
    useEffect(() => { onDraftChange(toChorusSettings(draft)); }, [draft, onDraftChange]);

    const update = (patch: Partial<Draft>) => setDraft(d => ({ ...d, ...patch }));

    const info = CHORUS_FRAMEWORK_INFO[draft.framework];
    const dirty = JSON.stringify(toChorusSettings(draft)) !== JSON.stringify(toChorusSettings(toDraft(contract.chorus)));
    const chorus = resolution.chorus;

    const save = async () => {
        setIsSaving(true);
        try {
            await updateContract(contract.id, { chorus: toChorusSettings(draft) });
            toast({ title: 'Enregistré', description: 'Paramètres Chorus Pro du contrat mis à jour.' });
            onSaved();
        } catch {
            toast({ title: 'Erreur', description: 'Enregistrement impossible.', variant: 'destructive' });
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <div className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2 md:col-span-2">
                    <Label>Cadre de facturation</Label>
                    <Select value={draft.framework} onValueChange={v => update({ framework: v as ChorusFramework })}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                            {CHORUS_FRAMEWORKS.map(f => <SelectItem key={f} value={f}>{CHORUS_FRAMEWORK_INFO[f].label}</SelectItem>)}
                        </SelectContent>
                    </Select>
                    <p className="text-sm text-muted-foreground">{info.description}</p>
                </div>

                {info.validator && (
                    <>
                        <div className="space-y-2">
                            <Label htmlFor="chorusValidatorSiret">SIRET du valideur ({info.validator})</Label>
                            <Input id="chorusValidatorSiret" placeholder="14 chiffres" value={draft.validatorSiret}
                                onChange={e => update({ validatorSiret: e.target.value })} />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="chorusValidatorService">Code service du valideur (si exigé)</Label>
                            <Input id="chorusValidatorService" value={draft.validatorServiceCode}
                                onChange={e => update({ validatorServiceCode: e.target.value })} />
                        </div>
                    </>
                )}

                <div className="space-y-2">
                    <Label htmlFor="chorusServiceCode">Code service du destinataire</Label>
                    <Input id="chorusServiceCode" placeholder="Vide : celui de la fiche client" value={draft.serviceCode}
                        onChange={e => update({ serviceCode: e.target.value })} />
                </div>
                <div className="space-y-2">
                    <Label htmlFor="chorusMarketNumber">Numéro de marché</Label>
                    <Input id="chorusMarketNumber" placeholder="Vide : celui de la fiche client" value={draft.marketNumber}
                        onChange={e => update({ marketNumber: e.target.value })} />
                </div>
            </div>

            <p className="text-sm text-muted-foreground">
                Engagements juridiques (bons de commande) : {draft.legalCommitments.length ? `${draft.legalCommitments.length} saisi(s)` : 'aucun'} —
                à gérer dans l'onglet <strong>Factures</strong> du contrat (numéro d'engagement, commande, IB, sites, bon de commande PDF).
            </p>

            <div className="flex justify-end">
                <Button onClick={save} disabled={!dirty || isSaving}>
                    {isSaving ? 'Enregistrement…' : 'Enregistrer'}
                </Button>
            </div>

            {chorus && (
                <div className="rounded-md border p-3 text-sm space-y-1">
                    <p className="font-medium">Dépôt d'une facture datée d'aujourd'hui</p>
                    <p>Cadre <strong>{chorus.framework}</strong> — destinataire <strong>{chorus.recipientSiret ?? '—'}</strong></p>
                    <p>Code service : <strong>{chorus.serviceCode ?? '—'}</strong>
                        {chorus.serviceCodeSource && ` (${chorus.serviceCodeSource === 'contract' ? 'contrat' : 'client'})`}</p>
                    <p>Engagement : <strong>{chorus.legalCommitment ?? '—'}</strong>
                        {chorus.legalCommitmentSource && ` (${chorus.legalCommitmentSource === 'contract' ? 'contrat' : 'client'})`}</p>
                    <p>Marché : <strong>{chorus.marketNumber ?? '—'}</strong></p>
                    {chorus.validatorSiret && <p>Valideur : <strong>{chorus.validatorSiret}</strong>{chorus.validatorServiceCode && ` — service ${chorus.validatorServiceCode}`}</p>}
                </div>
            )}
        </div>
    );
}
