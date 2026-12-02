'use client';

import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { MODULES_ARBRE, basculerModule, etatModule, normaliserModules } from '@/lib/modules';

/**
 * Droits par module : une case par module (tout le module, y compris ses pages à venir) et, dépliée, une case par
 * sous-module. Une partie des sous-modules cochée : case du module « partielle ».
 */
export function ChoixModules({ value, onChange, disabled }: { value: string[]; onChange: (modules: string[]) => void; disabled?: boolean }) {
    const [ouverts, setOuverts] = useState<Set<string>>(() => new Set(MODULES_ARBRE.filter(m => etatModule(value, m.id) === 'partiel').map(m => m.id)));
    const n = normaliserModules(value);
    const basculer = (id: string) => setOuverts(o => { const x = new Set(o); if (x.has(id)) x.delete(id); else x.add(id); return x; });
    return (
        <div className="divide-y rounded-md border">
            {MODULES_ARBRE.map(m => {
                const etat = etatModule(value, m.id);
                const ouvert = ouverts.has(m.id);
                const nb = etat === 'tout' ? m.sous.length : m.sous.filter(s => n.includes(`${m.id}.${s.id}`)).length;
                return (
                    <div key={m.id}>
                        <div className="flex items-center gap-2 px-3 py-2">
                            <Checkbox id={`mod-${m.id}`} disabled={disabled} checked={etat === 'tout' ? true : etat === 'partiel' ? 'indeterminate' : false}
                                onCheckedChange={v => onChange(basculerModule(value, m.id, null, v === true || (v === 'indeterminate')))} aria-label={`Module ${m.label}`} />
                            <label htmlFor={`mod-${m.id}`} className="flex-1 cursor-pointer text-sm font-medium">{m.label}</label>
                            <span className="text-xs text-muted-foreground">{etat === 'tout' ? 'tout le module' : etat === 'partiel' ? `${nb}/${m.sous.length}` : ''}</span>
                            <button type="button" className="rounded p-1 text-muted-foreground hover:bg-muted" onClick={() => basculer(m.id)} aria-expanded={ouvert} aria-label={`Détail du module ${m.label}`}>
                                {ouvert ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                            </button>
                        </div>
                        {ouvert && (
                            <div className="grid gap-x-4 gap-y-1.5 bg-muted/20 px-3 pb-2 pl-10 pt-1 sm:grid-cols-2">
                                {m.sous.map(s => (
                                    <label key={s.id} className="flex cursor-pointer items-center gap-2 text-sm">
                                        <Checkbox disabled={disabled} checked={etat === 'tout' || n.includes(`${m.id}.${s.id}`)} onCheckedChange={v => onChange(basculerModule(value, m.id, s.id, v === true))} />
                                        {s.label}
                                    </label>
                                ))}
                            </div>
                        )}
                    </div>
                );
            })}
        </div>
    );
}
