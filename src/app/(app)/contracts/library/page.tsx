'use client';

import { Files, ListChecks } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ExplorateurContratheque } from '@/components/contratheque/explorateur';
import { SuiviContratheque } from '@/components/contratheque/suivi';
import { useOngletUrl } from '@/components/fiches/fiche';

/**
 * Contrathèque : les documents de chaque contrat (société › agence › secteur › client › contrat, classés par
 * typologie) et le suivi (documents à valider, préavis, échéances).
 */
const ONGLETS = ['documents', 'suivi'] as const;

export default function ContrathequePage() {
    const [onglet, changer] = useOngletUrl<(typeof ONGLETS)[number]>(ONGLETS, 'documents');
    return (
        <div className="space-y-4">
            <div>
                <h1 className="text-2xl font-bold tracking-tight">Contrathèque</h1>
                <p className="text-muted-foreground">Les documents de vos contrats, classés par client et par typologie, et leur suivi.</p>
            </div>
            <Tabs value={onglet} onValueChange={v => changer(v as (typeof ONGLETS)[number])}>
                <TabsList>
                    <TabsTrigger value="documents"><Files className="mr-2 h-4 w-4" />Documents</TabsTrigger>
                    <TabsTrigger value="suivi"><ListChecks className="mr-2 h-4 w-4" />Suivi</TabsTrigger>
                </TabsList>
                <TabsContent value="documents" className="mt-4"><ExplorateurContratheque /></TabsContent>
                <TabsContent value="suivi" className="mt-4"><SuiviContratheque /></TabsContent>
            </Tabs>
        </div>
    );
}
