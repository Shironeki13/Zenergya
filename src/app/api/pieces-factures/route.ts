import { NextResponse, type NextRequest } from 'next/server';
import { AuthError, requireUser } from '@/lib/auth/server';
import { PerimetreError, gardePerimetre } from '@/lib/auth/perimetre-server';
import { deposerPiece, lirePieceContrat } from '@/services/pieces-jointes-admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const erreur = (error: unknown) => {
    if (error instanceof AuthError) return NextResponse.json({ error: error.message }, { status: error.status });
    if (error instanceof PerimetreError) return NextResponse.json({ error: error.message }, { status: 403 });
    return null;
};
const contratValide = (id: string) => /^[A-Za-z0-9_-]{1,64}$/.test(id);

/**
 * Dépôt d'une pièce à joindre aux factures d'un contrat (bon de commande, annexe) : POST /api/pieces-factures
 * (formulaire : fichier, contractId). PDF, PNG ou JPEG (image convertie en PDF) ; PDF protégé refusé ; 10 Mo au plus,
 * alerte au-delà de 4 Mo. Renvoie la pièce (à enregistrer sur l'engagement ou dans les annexes du contrat).
 */
export async function POST(request: NextRequest) {
    try {
        const user = await requireUser();
        const form = await request.formData();
        const fichier = form.get('fichier');
        const contractId = String(form.get('contractId') ?? '');
        if (!(fichier instanceof File)) return NextResponse.json({ error: 'Fichier manquant.' }, { status: 400 });
        if (!contratValide(contractId)) return NextResponse.json({ error: 'Contrat invalide.' }, { status: 400 });
        await gardePerimetre(user).exiger('contrat', contractId);
        try {
            const r = await deposerPiece(contractId, { nom: fichier.name, type: fichier.type, octets: new Uint8Array(await fichier.arrayBuffer()) }, user.email);
            return NextResponse.json(r);
        } catch (e) {
            return NextResponse.json({ error: (e as Error).message }, { status: 400 });
        }
    } catch (error) {
        const r = erreur(error);
        if (r) return r;
        console.error('Dépôt de pièce jointe :', error);
        return NextResponse.json({ error: 'Dépôt impossible.' }, { status: 500 });
    }
}

/** Consultation d'une pièce déposée : GET /api/pieces-factures?contractId=…&path=… */
export async function GET(request: NextRequest) {
    try {
        const q = request.nextUrl.searchParams;
        const contractId = q.get('contractId') ?? '', path = q.get('path') ?? '';
        if (!contratValide(contractId)) return NextResponse.json({ error: 'Contrat invalide.' }, { status: 400 });
        await gardePerimetre(await requireUser()).exiger('contrat', contractId);
        const b = await lirePieceContrat(contractId, path).catch(() => null);
        if (!b) return NextResponse.json({ error: 'Pièce introuvable.' }, { status: 404 });
        return new NextResponse(new Uint8Array(b), { headers: { 'Content-Type': 'application/pdf', 'Content-Length': String(b.length), 'Cache-Control': 'private, no-store', 'Content-Disposition': 'inline' } });
    } catch (error) {
        return erreur(error) ?? NextResponse.json({ error: 'Lecture impossible.' }, { status: 500 });
    }
}
