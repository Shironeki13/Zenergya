import 'server-only';
import { MODULES_ARBRE, TOUS_LES_MODULES, aAcces, normaliserModules } from '@/lib/modules';
import { cookies } from 'next/headers';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import type { User } from '@/lib/types';
import { SESSION_COOKIE } from './constants';
import { noterActeurRequete } from '@/lib/audit/trace';

/** Utilisateur authentifié ET autorisé à utiliser l'application. */
export type SessionUser = {
    uid: string;
    email: string;
    isAdmin: boolean;
    /** Contrathèque : valide les documents de contrat (garante des documents saisis). */
    isContratheque: boolean;
    /** Achats : valide les commandes au-delà du seuil « achats ». */
    isAcheteur: boolean;
    /** Fiche de la collection `users` (ou profil synthétique pour un admin d'amorçage). */
    profile: User;
};

export class AuthError extends Error {
    constructor(public status: 401 | 403, message: string) {
        super(message);
        this.name = 'AuthError';
    }
}

const ALL_MODULES = TOUS_LES_MODULES;

/**
 * Emails toujours administrateurs, même sans fiche dans `users`.
 * Sert à amorcer l'application (premier admin) ou en secours.
 */
function bootstrapAdminEmails(): Set<string> {
    return new Set(
        (process.env.ADMIN_EMAILS || '')
            .split(',')
            .map(e => e.trim().toLowerCase())
            .filter(Boolean)
    );
}

async function findUserDocByEmail(email: string) {
    const users = adminDb.collection('users');
    let snap = await users.where('email', '==', email).limit(1).get();
    if (snap.empty && email !== email.toLowerCase()) {
        snap = await users.where('email', '==', email.toLowerCase()).limit(1).get();
    }
    return snap.empty ? null : snap.docs[0];
}

/**
 * Détermine si un compte Firebase Auth a le droit d'utiliser l'application :
 * il doit avoir une fiche dans `users` (créée par un admin) ou figurer dans ADMIN_EMAILS.
 * Retourne null si l'accès est refusé.
 */
export async function resolveAppUser(uid: string, email: string | undefined, displayName?: string): Promise<SessionUser | null> {
    if (!email) return null;

    const isBootstrapAdmin = bootstrapAdminEmails().has(email.toLowerCase());
    const userDoc = await findUserDocByEmail(email);

    if (!userDoc) {
        if (!isBootstrapAdmin) return null;
        return {
            uid,
            email,
            isAdmin: true,
            isContratheque: true,
            isAcheteur: true,
            profile: {
                id: uid,
                name: displayName || email,
                email,
                roleId: 'bootstrap-admin',
                roleName: 'Administrateur',
                modules: ALL_MODULES,
                scope: { companyIds: ['*'], agencyIds: ['*'], sectorIds: ['*'] },
            },
        };
    }

    const data = userDoc.data();

    // Une fiche déjà rattachée à un autre compte Firebase ne peut pas être reprise
    // (empêche quelqu'un de créer un compte avec l'email d'un collaborateur).
    if (data.authUid && data.authUid !== uid) return null;

    let isAdmin = isBootstrapAdmin;
    // Admin d'amorçage : contrathèque de secours.
    let isContratheque = isBootstrapAdmin;
    let isAcheteur = isBootstrapAdmin;
    let roleName: string | undefined;
    let modulesDuRole: string[] | undefined;
    if (data.roleId) {
        const roleSnap = await adminDb.collection('roles').doc(data.roleId).get();
        if (roleSnap.exists) {
            roleName = roleSnap.get('name');
            modulesDuRole = roleSnap.get('modules') as string[] | undefined;
            isAdmin = isAdmin || roleSnap.get('isAdmin') === true;
            isContratheque = isContratheque || roleSnap.get('isContratheque') === true;
            isAcheteur = isAcheteur || roleSnap.get('isAcheteur') === true;
        }
    }

    // Un administrateur valide d'office les documents de contrat ; le droit « Contrathèque » désigne les autres valideurs.
    isContratheque = isContratheque || isAdmin;

    return {
        uid,
        email,
        isAdmin,
        isContratheque,
        isAcheteur,
        profile: {
            id: userDoc.id,
            name: data.name || displayName || email,
            firstName: data.firstName,
            email: data.email,
            roleId: data.roleId,
            roleName: roleName ?? data.roleName,
            managerId: data.managerId ?? null,
            // Droits de l'utilisateur ; sans droits propres, ceux du modèle de son rôle.
            modules: normaliserModules(Array.isArray(data.modules) ? data.modules : modulesDuRole ?? []),
            scope: data.scope || { companyIds: [], agencyIds: [], sectorIds: [] },
        },
    };
}

/** Rattache la fiche `users` au compte Firebase lors de la première connexion. */
export async function linkAuthUid(user: SessionUser): Promise<void> {
    if (user.profile.roleId === 'bootstrap-admin') return;
    const ref = adminDb.collection('users').doc(user.profile.id);
    const snap = await ref.get();
    if (snap.exists && !snap.get('authUid')) {
        await ref.update({ authUid: user.uid });
    }
}

/**
 * Aligne les custom claims Firebase (lus par les règles Firestore / Storage) sur les droits applicatifs.
 * `zen` = utilisateur autorisé, `admin` = administrateur, `param` = module Paramétrage. Retourne true si les claims ont changé.
 */
export async function syncClaims(uid: string, user: SessionUser | null): Promise<boolean> {
    const record = await adminAuth.getUser(uid);
    const current = record.customClaims || {};
    const zen = user !== null;
    const admin = user?.isAdmin === true;
    // `param` : module « Paramétrage » — autorise l'écriture des référentiels (règles Firestore).
    const param = admin || aAcces(user?.profile.modules, 'parametrage', 'parametrage');

    if (current.zen === zen && (current.admin === true) === admin && (current.param === true) === (zen && param)) return false;

    const { zen: _z, admin: _a, param: _p, ...others } = current;
    await adminAuth.setCustomUserClaims(uid, zen ? { ...others, zen: true, admin, param } : others);
    if (!zen) {
        // Coupe aussi les jetons déjà émis.
        await adminAuth.revokeRefreshTokens(uid);
    }
    return true;
}

/** Lit et vérifie le cookie de session de la requête en cours. */
export async function getSessionUser(): Promise<SessionUser | null> {
    const cookieStore = await cookies();
    const sessionCookie = cookieStore.get(SESSION_COOKIE)?.value;
    if (!sessionCookie) return null;

    try {
        const decoded = await adminAuth.verifySessionCookie(sessionCookie, true);
        // Auteur des écritures de la requête (traçabilité).
        noterActeurRequete(decoded.email);
        // Les droits sont relus à chaque fois : un utilisateur retiré perd l'accès immédiatement.
        return await resolveAppUser(decoded.uid, decoded.email, decoded.name);
    } catch {
        return null;
    }
}

export async function requireUser(): Promise<SessionUser> {
    const user = await getSessionUser();
    if (!user) throw new AuthError(401, 'Authentification requise.');
    return user;
}

export async function requireAdmin(): Promise<SessionUser> {
    const user = await requireUser();
    if (!user.isAdmin) throw new AuthError(403, 'Droits administrateur requis.');
    return user;
}

/** Valider ou refuser les documents de contrat : la contrathèque et les administrateurs. */
export async function requireContratheque(): Promise<SessionUser> {
    const user = await requireUser();
    if (!user.isContratheque && !user.isAdmin) throw new AuthError(403, 'Réservé à la contrathèque et aux administrateurs.');
    return user;
}

/**
 * Contrôle serveur des modules : l'utilisateur a-t-il le module (entier) ou l'un des sous-modules donnés ? Sinon,
 * refus (403). Les administrateurs ont tout.
 */
export function exigerModule(user: SessionUser, module: string, ...sous: string[]): void {
    if (user.isAdmin || aAcces(user.profile.modules, module, ...sous)) return;
    const m = MODULES_ARBRE.find(x => x.id === module);
    const libelles = sous.map(id => m?.sous.find(x => x.id === id)?.label ?? id);
    throw new AuthError(403, `Accès refusé : réservé au module « ${m?.label ?? module} »${libelles.length ? ` (${libelles.join(' ou ')})` : ''}.`);
}

/** Session requise et module (ou sous-module) autorisé. */
export async function requireModule(module: string, ...sous: string[]): Promise<SessionUser> {
    const user = await requireUser();
    exigerModule(user, module, ...sous);
    return user;
}
