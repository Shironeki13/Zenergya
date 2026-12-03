import { NextRequest, NextResponse } from 'next/server';
import { AuthError, requireUser } from '@/lib/auth/server';
import { gardePerimetre, PerimetreError } from '@/lib/auth/perimetre-server';
import { annexeGenereeFacture, lirePieceFacture } from '@/services/pieces-jointes-admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Pièces jointes figées d'une facture émise : /api/documents/invoices/{id}/pieces?n=1 (1re pièce)
 * ou ?fusion=1 (facture et pièces dans un seul PDF), ou ?fiche=revision|recap (fiche de révision, récapitulatif par site, générés à la demande,
 * proformas compris). Session et périmètre requis ; empreinte vérifiée pour les pièces figées.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ kind: string; id: string }> }) {
    const { kind, id } = await params;
    if (kind !== 'invoices') return NextResponse.json({ error: 'Type de document inconnu.' }, { status: 404 });
    try {
        await gardePerimetre(await requireUser()).exiger('facture', id);
    } catch (error) {
        return NextResponse.json({ error: (error as Error).message }, { status: error instanceof AuthError ? error.status : error instanceof PerimetreError ? 403 : 401 });
    }
    const q = request.nextUrl.searchParams;
    const fiche = q.get('fiche');
    if (fiche === 'revision' || fiche === 'recap') {
        try {
            const { buffer, filename } = await annexeGenereeFacture(id, fiche);
            return new NextResponse(new Uint8Array(buffer), { headers: { 'Content-Type': 'application/pdf', 'Content-Length': String(buffer.length), 'Cache-Control': 'private, no-store', 'Content-Disposition': `inline; filename="${filename.replace(/"/g, '')}"` } });
        } catch (error) {
            const message = (error as Error).message;
            if (!/introuvable|Pas de/.test(message)) console.error(`Annexe ${fiche} ${id} :`, error);
            return NextResponse.json({ error: /introuvable|Pas de/.test(message) ? message : 'Génération impossible.' }, { status: /introuvable|Pas de/.test(message) ? 404 : 500 });
        }
    }
    const n = q.get('fusion') ? 'fusion' as const : Number(q.get('n')) - 1;
    if (n !== 'fusion' && !(Number.isInteger(n) && n >= 0)) return NextResponse.json({ error: 'Pièce inconnue.' }, { status: 400 });
    try {
        const { buffer, filename } = await lirePieceFacture(id, n);
        return new NextResponse(new Uint8Array(buffer), {
            headers: {
                'Content-Type': 'application/pdf', 'Content-Length': String(buffer.length), 'Cache-Control': 'private, no-store',
                'Content-Disposition': `${q.get('download') ? 'attachment' : 'inline'}; filename="${filename.replace(/"/g, '')}"`,
            },
        });
    } catch (error) {
        const message = (error as Error).message;
        console.error(`Pièce ${id} :`, error);
        return NextResponse.json({ error: message }, { status: /introuvable|Pas de/.test(message) ? 404 : 500 });
    }
}
