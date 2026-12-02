'use client';

import { useState } from 'react';
import { History, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import { lireServeur } from '@/services/lecture';

type Marques = { createdAt?: unknown; createdBy?: unknown; updatedAt?: unknown; updatedBy?: unknown };
type Entree = { id: string; action: 'creation' | 'modification' | 'suppression'; par: string; le: string; champs: Record<string, { avant: unknown; apres: unknown }> };

const ACTIONS: Record<Entree['action'], string> = { creation: 'Création', modification: 'Modification', suppression: 'Suppression' };

/** Date et heure lisibles (Paris) ; texte vide si la date est absente ou illisible. */
export function dateHeure(v: unknown): string {
    if (!v) return '';
    const d = new Date(typeof v === 'string' ? v : (v as { seconds?: number }).seconds ? (v as { seconds: number }).seconds * 1000 : String(v));
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' });
}

const lisible = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : typeof v === 'string' ? v : JSON.stringify(v));

/**
 * Traçabilité d'un objet : « Créé le … par … · Modifié le … par … » et, pour les objets journalisés, l'historique
 * des modifications (champs avant → après), lu par le serveur avec le contrôle du périmètre.
 */
export function Tracabilite({ objet: o, collection, id, className }: { objet: object | null | undefined; collection?: string; id?: string; className?: string }) {
    const objet = o as Marques | null | undefined;
    const [ouvert, setOuvert] = useState(false);
    const [entrees, setEntrees] = useState<Entree[] | null>(null);
    const [erreur, setErreur] = useState<string | null>(null);
    const cree = dateHeure(objet?.createdAt), modifie = dateHeure(objet?.updatedAt);
    const ouvrir = async () => {
        setOuvert(true);
        if (!collection || !id) return;
        setEntrees(null); setErreur(null);
        try { setEntrees(await lireServeur<Entree[]>('historique', { collection, id }, [])); } catch (e) { setErreur(e instanceof Error ? e.message : 'Historique indisponible.'); }
    };
    if (!cree && !modifie && !collection) return null;
    return (
        <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground ${className ?? ''}`}>
            {cree && <span>Créé le {cree}{objet?.createdBy ? ` par ${String(objet.createdBy)}` : ''}</span>}
            {modifie && String(objet?.updatedAt) !== String(objet?.createdAt) && <span>· Modifié le {modifie}{objet?.updatedBy ? ` par ${String(objet.updatedBy)}` : ''}</span>}
            {collection && id && (
                <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={ouvrir}>
                    <History className="mr-1 h-3.5 w-3.5" />Historique
                </Button>
            )}
            <Dialog open={ouvert} onOpenChange={setOuvert}>
                <DialogContent className="max-w-2xl">
                    <DialogHeader>
                        <DialogTitle>Historique des modifications</DialogTitle>
                        <DialogDescription>Qui a créé, modifié ou supprimé cet élément, et quand (conservé 3 ans).</DialogDescription>
                    </DialogHeader>
                    {erreur ? <p className="text-sm text-destructive">{erreur}</p>
                        : entrees === null ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Chargement…</p>
                        : entrees.length === 0 ? <p className="text-sm text-muted-foreground">Aucune modification enregistrée depuis la mise en place de l&apos;historique.</p>
                        : (
                            <ScrollArea className="max-h-[60vh] pr-3">
                                <ol className="space-y-3">
                                    {entrees.map(e => (
                                        <li key={e.id} className="rounded-md border p-3">
                                            <div className="flex flex-wrap justify-between gap-2 text-sm">
                                                <span className="font-medium">{ACTIONS[e.action] ?? e.action}</span>
                                                <span className="text-muted-foreground">{dateHeure(e.le)} · {e.par}</span>
                                            </div>
                                            {Object.keys(e.champs ?? {}).length > 0 && e.action !== 'suppression' && (
                                                <table className="mt-2 w-full text-xs">
                                                    <tbody>
                                                        {Object.entries(e.champs).map(([k, c]) => (
                                                            <tr key={k} className="align-top">
                                                                <td className="w-1/4 py-0.5 pr-2 font-mono text-muted-foreground">{k}</td>
                                                                {e.action === 'modification' && <td className="w-[37%] break-all py-0.5 pr-2 text-muted-foreground line-through">{lisible(c.avant)}</td>}
                                                                <td className="break-all py-0.5">{lisible(c.apres)}</td>
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                </table>
                                            )}
                                        </li>
                                    ))}
                                </ol>
                            </ScrollArea>
                        )}
                </DialogContent>
            </Dialog>
        </div>
    );
}
