
'use client';
import { Tracabilite } from '@/components/audit/tracabilite';
import { normaliserModules, resumeModules } from '@/lib/modules';
import { ChoixModules } from '@/components/users/choix-modules';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger, DialogClose } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { PlusCircle, Trash2, Edit, Loader2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import type { User, Role } from "@/lib/types";
import {
    createUser, updateUser, deleteUser,
    createRole, updateRole, deleteRole,
} from "@/services/firestore";
import { useData } from '@/context/data-context';
import { Switch } from "@/components/ui/switch";
import { syncUserAccess } from '@/lib/auth/actions';

/** Réaligne les droits Firebase d'un compte ; en cas d'échec, ils seront recalculés à sa prochaine connexion. */
async function syncAccess(...emails: (string | undefined)[]) {
    for (const email of new Set(emails.filter(Boolean) as string[])) {
        try {
            await syncUserAccess(email);
        } catch (error) {
            console.error("Synchronisation des droits impossible pour", email, error);
        }
    }
}


// Section pour les Rôles
const RolesSection = () => {
    const { roles, reloadData, isLoading } = useData();
    const { toast } = useToast();

    const [isSubmitting, setIsSubmitting] = useState(false);
    const [dialogOpen, setDialogOpen] = useState(false);
    const [editingRole, setEditingRole] = useState<Role | null>(null);
    const [roleToDelete, setRoleToDelete] = useState<Role | null>(null);
    const [name, setName] = useState('');
    const [isAdminRole, setIsAdminRole] = useState(false);
    const [contrathequeRole, setContrathequeRole] = useState(false);
    const [acheteurRole, setAcheteurRole] = useState(false);
    const [modulesRole, setModulesRole] = useState<string[]>([]);

    const resetForm = () => { setName(''); setIsAdminRole(false); setContrathequeRole(false); setAcheteurRole(false); setModulesRole([]); setEditingRole(null); };

    const handleOpenDialog = (role: Role | null = null) => {
        setEditingRole(role);
        setName(role ? role.name : '');
        setIsAdminRole(role?.isAdmin === true);
        setContrathequeRole(role?.isContratheque === true);
        setAcheteurRole(role?.isAcheteur === true);
        setModulesRole(normaliserModules(role?.modules ?? []).filter(m => m !== 'pilotage' || (role?.modules ?? []).length > 0));
        setDialogOpen(true);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!name.trim()) return;
        setIsSubmitting(true);
        try {
            if (editingRole) {
                await updateRole(editingRole.id, { name, isAdmin: isAdminRole, isContratheque: contrathequeRole, isAcheteur: acheteurRole, modules: modulesRole });
                toast({ title: "Succès", description: "Rôle mis à jour." });
            } else {
                await createRole({ name, isAdmin: isAdminRole, isContratheque: contrathequeRole, isAcheteur: acheteurRole, modules: modulesRole });
                toast({ title: "Succès", description: "Rôle créé." });
            }
            await reloadData(['roles']);
            setDialogOpen(false);
            resetForm();
        } catch (error) {
            toast({ title: "Erreur", description: "L'opération a échoué.", variant: "destructive" });
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleDelete = async () => {
        if (!roleToDelete) return;
        try {
            await deleteRole(roleToDelete.id);
            toast({ title: "Succès", description: "Rôle supprimé." });
            await reloadData(['roles']);
            setRoleToDelete(null);
        } catch (error) {
            toast({ title: "Erreur", description: "Impossible de supprimer le rôle.", variant: "destructive" });
        }
    };

    return (
        <Card>
            <CardHeader>
                <div className="flex justify-between items-center">
                    <div>
                        <CardTitle>Rôles</CardTitle>
                        <CardDescription>Gérez les rôles des utilisateurs.</CardDescription>
                    </div>
                    <Button size="sm" className="gap-1" onClick={() => handleOpenDialog()}>
                        <PlusCircle className="h-4 w-4" /> Créer un Rôle
                    </Button>
                </div>
            </CardHeader>
            <CardContent>
                <div className="border rounded-md">
                    <Table>
                        <TableHeader><TableRow><TableHead>Nom du Rôle</TableHead><TableHead className="w-[100px] text-right">Actions</TableHead></TableRow></TableHeader>
                        <TableBody>
                            {isLoading ? (<TableRow><TableCell colSpan={2} className="text-center h-24"><Loader2 className="mx-auto h-8 w-8 animate-spin text-muted-foreground" /></TableCell></TableRow>
                            ) : roles.length === 0 ? (<TableRow><TableCell colSpan={2} className="text-center">Aucun rôle trouvé.</TableCell></TableRow>
                            ) : (
                                roles.map(role => (
                                    <TableRow key={role.id}>
                                        <TableCell className="font-medium">{role.name}{role.isAdmin && <span className="ml-2 text-xs text-muted-foreground">(administrateur)</span>}{role.isContratheque && <span className="ml-2 text-xs text-muted-foreground">(contrathèque)</span>}{role.isAcheteur && <span className="ml-2 text-xs text-muted-foreground">(achats)</span>}</TableCell>
                                        <TableCell className="text-right">
                                            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => handleOpenDialog(role)}><Edit className="h-4 w-4" /></Button>
                                            <Dialog open={!!roleToDelete && roleToDelete.id === role.id} onOpenChange={(isOpen) => !isOpen && setRoleToDelete(null)}>
                                                <DialogTrigger asChild>
                                                    <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive" onClick={() => setRoleToDelete(role)}><Trash2 className="h-4 w-4" /></Button>
                                                </DialogTrigger>
                                                <DialogContent>
                                                    <DialogHeader><DialogTitle>Supprimer {roleToDelete?.name}</DialogTitle><DialogDescription>Cette action est irréversible. Les utilisateurs assignés à ce rôle perdront leurs permissions.</DialogDescription></DialogHeader>
                                                    <DialogFooter>
                                                        <Button variant="outline" onClick={() => setRoleToDelete(null)}>Annuler</Button>
                                                        <Button variant="destructive" onClick={handleDelete}>Confirmer</Button>
                                                    </DialogFooter>
                                                </DialogContent>
                                            </Dialog>
                                        </TableCell>
                                    </TableRow>
                                ))
                            )}
                        </TableBody>
                    </Table>
                </div>
                <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
                    <DialogContent className="max-h-[90vh] overflow-y-auto">
                        <DialogHeader><DialogTitle>{editingRole ? "Modifier le rôle" : "Nouveau Rôle"}</DialogTitle></DialogHeader>
                        {editingRole && <Tracabilite objet={editingRole} collection="roles" id={editingRole.id} />}
                        <form onSubmit={handleSubmit} className="space-y-4">
                            <div className="space-y-2"><Label htmlFor="roleName">Nom du Rôle</Label><Input id="roleName" value={name} onChange={e => setName(e.target.value)} required /></div>
                            <div className="flex items-center justify-between gap-4 rounded-md border p-3">
                                <div className="space-y-0.5">
                                    <Label htmlFor="roleIsAdmin">Administrateur</Label>
                                    <p className="text-xs text-muted-foreground">Gestion des utilisateurs et des rôles, suppressions sensibles.</p>
                                </div>
                                <Switch id="roleIsAdmin" checked={isAdminRole} onCheckedChange={setIsAdminRole} />
                            </div>
                            <div className="flex items-center justify-between gap-4 rounded-md border p-3">
                                <div className="space-y-0.5">
                                    <Label htmlFor="roleContratheque">Contrathèque</Label>
                                    <p className="text-xs text-muted-foreground">Contrôle et valide les documents de contrat (base marché, avenants, OS, reconductions, résiliations, syndic, BE). Seule à pouvoir le faire.</p>
                                </div>
                                <Switch id="roleContratheque" checked={contrathequeRole} onCheckedChange={setContrathequeRole} />
                            </div>
                            <div className="flex items-center justify-between gap-4 rounded-md border p-3">
                                <div className="space-y-0.5">
                                    <Label htmlFor="roleAcheteur">Achats</Label>
                                    <p className="text-xs text-muted-foreground">Valide les commandes d&apos;achat au-delà du seuil « achats » (après les responsables N+1 et N+2).</p>
                                </div>
                                <Switch id="roleAcheteur" checked={acheteurRole} onCheckedChange={setAcheteurRole} />
                            </div>
                            <div className="space-y-2">
                                <Label>Modèle de droits par module</Label>
                                <p className="text-xs text-muted-foreground">Proposé aux utilisateurs de ce rôle (bouton « Appliquer le modèle du rôle » sur leur fiche), et appliqué à ceux qui n&apos;ont pas de droits propres.{isAdminRole ? ' Un administrateur a de toute façon accès à tout.' : ''}</p>
                                <ChoixModules value={modulesRole} onChange={setModulesRole} disabled={isAdminRole} />
                            </div>
                            <DialogFooter>
                                <DialogClose asChild><Button variant="outline">Annuler</Button></DialogClose>
                                <Button type="submit" disabled={isSubmitting}>{isSubmitting ? "Enregistrement..." : "Enregistrer"}</Button>
                            </DialogFooter>
                        </form>
                    </DialogContent>
                </Dialog>
            </CardContent>
        </Card>
    );
};

// Section pour les Utilisateurs
const UsersSection = () => {
    const { users, roles, companies, agencies, sectors, reloadData, isLoading } = useData();
    const { toast } = useToast();

    const [isSubmitting, setIsSubmitting] = useState(false);
    const [dialogOpen, setDialogOpen] = useState(false);
    const [editingUser, setEditingUser] = useState<User | null>(null);
    const [userToDelete, setUserToDelete] = useState<User | null>(null);

    const [name, setName] = useState('');
    const [firstName, setFirstName] = useState('');
    const [email, setEmail] = useState('');
    const [roleId, setRoleId] = useState('');
    const [managerId, setManagerId] = useState('');
    const [hourlyCost, setHourlyCost] = useState('');
    const [autoValidation, setAutoValidation] = useState('');
    const [plafond, setPlafond] = useState('');

    // Permissions
    const [selectedModules, setSelectedModules] = useState<string[]>([]);
    // Droits du rôle (modèle) ou droits propres à l'utilisateur.
    const [suitRole, setSuitRole] = useState(true);
    const [selectedCompanyIds, setSelectedCompanyIds] = useState<string[]>([]);
    const [selectedAgencyIds, setSelectedAgencyIds] = useState<string[]>([]);
    const [selectedSectorIds, setSelectedSectorIds] = useState<string[]>([]);


    const resetForm = () => {
        setName('');
        setFirstName('');
        setEmail('');
        setRoleId('');
        setManagerId('');
        setHourlyCost('');
        setAutoValidation('');
        setPlafond('');
        setSelectedModules([]);
        setSuitRole(true);
        setSelectedCompanyIds([]);
        setSelectedAgencyIds([]);
        setSelectedSectorIds([]);
        setEditingUser(null);
    };

    const handleOpenDialog = (user: User | null = null) => {
        setEditingUser(user);
        if (user) {
            setName(user.name);
            setFirstName(user.firstName || '');
            setEmail(user.email);
            setRoleId(user.roleId);
            setManagerId(user.managerId ?? '');
            setHourlyCost(user.hourlyCost ? String(user.hourlyCost).replace('.', ',') : '');
            setAutoValidation(typeof user.autoValidationLimit === 'number' ? String(user.autoValidationLimit).replace('.', ',') : '');
            setPlafond(typeof user.validationLimit === 'number' ? String(user.validationLimit).replace('.', ',') : '');
            setSuitRole(!Array.isArray(user.modules));
            setSelectedModules(Array.isArray(user.modules) ? normaliserModules(user.modules) : normaliserModules(roles.find(r => r.id === user.roleId)?.modules ?? []));
            setSelectedCompanyIds(user.scope?.companyIds || []);
            setSelectedAgencyIds(user.scope?.agencyIds || []);
            setSelectedSectorIds(user.scope?.sectorIds || []);
        } else {
            resetForm();
        }
        setDialogOpen(true);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!name.trim() || !email.trim() || !roleId) return;
        setIsSubmitting(true);
        try {
            const normalizedEmail = email.trim().toLowerCase();
            const emailChanged = !!editingUser && editingUser.email.trim().toLowerCase() !== normalizedEmail;
            const userData = {
                name,
                firstName,
                email: normalizedEmail,
                // Nouvel email : la fiche sera rattachée au compte Firebase correspondant à sa prochaine connexion.
                ...(emailChanged && { authUid: null }),
                roleId,
                managerId: managerId || null,
                hourlyCost: Number(hourlyCost.replace(',', '.')) > 0 ? Number(hourlyCost.replace(',', '.')) : null,
                // Vide : valeur par défaut de la société. Zéro est une vraie valeur (aucune autovalidation, ou ne valide rien).
                autoValidationLimit: montantOuNul(autoValidation),
                validationLimit: montantOuNul(plafond),
                // Droits du rôle : rien de propre (null) ; le modèle du rôle s'applique, y compris ses changements à venir.
                modules: suitRole ? null : selectedModules,
                scope: {
                    companyIds: selectedCompanyIds,
                    agencyIds: selectedAgencyIds,
                    sectorIds: selectedSectorIds
                }
            };
            if (editingUser) {
                await updateUser(editingUser.id, userData);
                await syncAccess(editingUser.email, normalizedEmail);
                toast({ title: "Succès", description: "Utilisateur mis à jour." });
            } else {
                await createUser(userData);
                await syncAccess(normalizedEmail);
                toast({ title: "Succès", description: "Utilisateur créé." });
            }
            await reloadData(['users']);
            setDialogOpen(false);
            resetForm();
        } catch (error) {
            toast({ title: "Erreur", description: "L'opération a échoué.", variant: "destructive" });
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleDelete = async () => {
        if (!userToDelete) return;
        try {
            await deleteUser(userToDelete.id);
            await syncAccess(userToDelete.email);
            toast({ title: "Succès", description: "L'utilisateur a été supprimé." });
            await reloadData(['users']);
            setUserToDelete(null);
        } catch (error) {
            toast({ title: "Erreur", description: "Impossible de supprimer l'utilisateur.", variant: "destructive" });
        }
    };

    const usersWithDetails = useMemo(() => {
        const roleMap = new Map(roles.map(r => [r.id, r.name]));
        return users.map(user => ({
            ...user,
            roleName: roleMap.get(user.roleId) || 'N/A'
        }));
    }, [users, roles]);

    // Filtered lists for scope selection
    const filteredAgencies = useMemo(() => {
        if (selectedCompanyIds.includes('*')) return agencies; // All agencies if all companies selected (or handle logic differently?)
        // Actually if * companies, we probably want to allow selecting * agencies or specific agencies from all?
        // Usually if * companies, it implies access to all agencies of all companies.
        // But let's stick to the drill down. If * companies, show all agencies.
        if (selectedCompanyIds.length === 0) return [];
        return agencies.filter(a => selectedCompanyIds.includes(a.companyId));
    }, [agencies, selectedCompanyIds]);

    const filteredSectors = useMemo(() => {
        if (selectedAgencyIds.includes('*')) return sectors;
        if (selectedAgencyIds.length === 0) return [];
        return sectors.filter(s => selectedAgencyIds.includes(s.agencyId));
    }, [sectors, selectedAgencyIds]);

    return (
        <Card>
            <CardHeader>
                <div className="flex justify-between items-center">
                    <div>
                        <CardTitle>Utilisateurs</CardTitle>
                        <CardDescription>Gérez les utilisateurs et leurs rôles.</CardDescription>
                    </div>
                    <Button size="sm" className="gap-1" onClick={() => handleOpenDialog()}>
                        <PlusCircle className="h-4 w-4" /> Créer un Utilisateur
                    </Button>
                </div>
            </CardHeader>
            <CardContent>
                <div className="border rounded-md">
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Nom</TableHead>
                                <TableHead>Prénom</TableHead>
                                <TableHead>Email</TableHead>
                                <TableHead>Rôle</TableHead>
                                <TableHead className="w-[100px] text-right">Actions</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {isLoading ? (<TableRow><TableCell colSpan={5} className="text-center h-24"><Loader2 className="mx-auto h-8 w-8 animate-spin text-muted-foreground" /></TableCell></TableRow>
                            ) : usersWithDetails.length === 0 ? (<TableRow><TableCell colSpan={5} className="text-center">Aucun utilisateur.</TableCell></TableRow>
                            ) : (
                                usersWithDetails.map(user => (
                                    <TableRow key={user.id}>
                                        <TableCell className="font-medium">{user.name}</TableCell>
                                        <TableCell>{user.firstName || '-'}</TableCell>
                                        <TableCell>{user.email}</TableCell>
                                        <TableCell>{user.roleName}</TableCell>
                                        <TableCell className="text-right">
                                            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => handleOpenDialog(user)}><Edit className="h-4 w-4" /></Button>
                                            <Dialog open={!!userToDelete && userToDelete.id === user.id} onOpenChange={(isOpen) => !isOpen && setUserToDelete(null)}>
                                                <DialogTrigger asChild>
                                                    <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive" onClick={() => setUserToDelete(user)}><Trash2 className="h-4 w-4" /></Button>
                                                </DialogTrigger>
                                                <DialogContent>
                                                    <DialogHeader>
                                                        <DialogTitle>Supprimer {userToDelete?.name}</DialogTitle>
                                                        <DialogDescription>Cette action est irréversible et supprimera l'accès de l'utilisateur.</DialogDescription>
                                                    </DialogHeader>
                                                    <DialogFooter>
                                                        <Button variant="outline" onClick={() => setUserToDelete(null)}>Annuler</Button>
                                                        <Button variant="destructive" onClick={handleDelete}>Confirmer</Button>
                                                    </DialogFooter>
                                                </DialogContent>
                                            </Dialog>
                                        </TableCell>
                                    </TableRow>
                                ))
                            )}
                        </TableBody>
                    </Table>
                </div>
                <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
                    <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
                        <DialogHeader><DialogTitle>{editingUser ? "Modifier l'utilisateur" : "Nouvel utilisateur"}</DialogTitle></DialogHeader>
                        {editingUser && <Tracabilite objet={editingUser} collection="users" id={editingUser.id} />}
                        <form onSubmit={handleSubmit} className="space-y-6">
                            <div className="grid grid-cols-2 gap-4">
                                <div className="space-y-2">
                                    <Label htmlFor="userName">Nom</Label>
                                    <Input id="userName" value={name} onChange={e => setName(e.target.value)} required />
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="userFirstName">Prénom</Label>
                                    <Input id="userFirstName" value={firstName} onChange={e => setFirstName(e.target.value)} />
                                </div>
                                <div className="space-y-2 col-span-2">
                                    <Label htmlFor="userEmail">Email</Label>
                                    <Input id="userEmail" type="email" value={email} onChange={e => setEmail(e.target.value)} required />
                                </div>
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="role">Rôle</Label>
                                <Select onValueChange={setRoleId} value={roleId}>
                                    <SelectTrigger><SelectValue placeholder="Sélectionner un rôle" /></SelectTrigger>
                                    <SelectContent>
                                        {roles.map(r => <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>)}
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="manager">Responsable (N+1)</Label>
                                <Select onValueChange={v => setManagerId(v === 'aucun' ? '' : v)} value={managerId || 'aucun'}>
                                    <SelectTrigger id="manager"><SelectValue /></SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="aucun">Aucun</SelectItem>
                                        {users.filter(u => u.id !== editingUser?.id).map(u => <SelectItem key={u.id} value={u.id}>{[u.firstName, u.name].filter(Boolean).join(' ')}</SelectItem>)}
                                    </SelectContent>
                                </Select>
                                <p className="text-xs text-muted-foreground">Valide les commandes d&apos;achat de cet utilisateur au-delà du seuil d&apos;autovalidation ; son propre responsable est le N+2.</p>
                            </div>
                            <div className="grid gap-3 sm:grid-cols-2">
                                <div className="space-y-2">
                                    <Label htmlFor="auto-validation">Commandes : autovalidation jusqu&apos;à (€ HT)</Label>
                                    <Input id="auto-validation" inputMode="decimal" value={autoValidation} onChange={e => setAutoValidation(e.target.value)} placeholder="Celui de la société" />
                                    <p className="text-xs text-muted-foreground">Jusqu&apos;à ce montant, il valide lui-même ses commandes. Vide : montant par défaut de la société.</p>
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="plafond-validation">Commandes : valide jusqu&apos;à (€ HT)</Label>
                                    <Input id="plafond-validation" inputMode="decimal" value={plafond} onChange={e => setPlafond(e.target.value)} placeholder="Celui de la société" />
                                    <p className="text-xs text-muted-foreground">Plafond pour valider les commandes de son équipe ; au-delà, la commande monte à son propre responsable. Vide : plafond par défaut de la société.</p>
                                </div>
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="hourly-cost">Coût horaire interne (€ / h)</Label>
                                <Input id="hourly-cost" inputMode="decimal" value={hourlyCost} onChange={e => setHourlyCost(e.target.value)} placeholder="Celui de la société" />
                                <p className="text-xs text-muted-foreground">Valorise les heures saisies par cet utilisateur sur les affaires et les contrats. Vide : coût horaire de main-d&apos;œuvre de la société.</p>
                            </div>

                            <div className="space-y-4 border-t pt-4">
                                <h3 className="font-medium">Modules accessibles</h3>
                                {(() => {
                                    const role = roles.find(x => x.id === roleId);
                                    const modele = normaliserModules(role?.modules ?? []);
                                    const affiches = suitRole ? modele : selectedModules;
                                    return (
                                        <>
                                            <RadioGroup value={suitRole ? 'role' : 'propres'} className="grid gap-2 sm:grid-cols-2"
                                                onValueChange={v => { const role_ = v === 'role'; if (!role_ && suitRole) setSelectedModules(modele); setSuitRole(role_); }}>
                                                <Label className="flex cursor-pointer items-start gap-2 rounded-md border p-2 text-sm font-normal">
                                                    <RadioGroupItem value="role" className="mt-0.5" />
                                                    <span><span className="font-medium">Droits du rôle{role ? ` « ${role.name} »` : ''}</span><span className="block text-xs text-muted-foreground">Suit le modèle du rôle, y compris ses changements (Rôles).</span></span>
                                                </Label>
                                                <Label className="flex cursor-pointer items-start gap-2 rounded-md border p-2 text-sm font-normal">
                                                    <RadioGroupItem value="propres" className="mt-0.5" />
                                                    <span><span className="font-medium">Droits propres</span><span className="block text-xs text-muted-foreground">Cases de cet utilisateur, à la place du modèle du rôle.</span></span>
                                                </Label>
                                            </RadioGroup>
                                            <p className="text-xs text-muted-foreground">Un module coché donne tout le module (y compris ses pages à venir) ; dépliez-le pour ne cocher que certaines parties. Contrôlé à l&apos;écran et sur le serveur. {resumeModules(affiches)}.{suitRole && !role?.modules?.length ? ' Ce rôle n\'a pas encore de modèle : seulement le Pilotage.' : ''}</p>
                                            <ChoixModules key={suitRole ? `role-${roleId}` : 'propres'} value={affiches} onChange={setSelectedModules} disabled={suitRole} />
                                        </>
                                    );
                                })()}
                            </div>

                            <div className="space-y-4 border-t pt-4">
                                <h3 className="font-medium">Périmètre (Scope)</h3>

                                <div className="space-y-2">
                                    <Label>Sociétés</Label>
                                    <div className="grid grid-cols-2 gap-2 border p-2 rounded-md max-h-32 overflow-y-auto">
                                        <div className="flex items-center space-x-2 col-span-2 pb-2 border-b mb-2">
                                            <input
                                                type="checkbox"
                                                id="company-all"
                                                checked={selectedCompanyIds.includes('*')}
                                                onChange={(e) => {
                                                    if (e.target.checked) {
                                                        setSelectedCompanyIds(['*']);
                                                        // If all companies, we might want to reset agencies/sectors or auto-select all?
                                                        // For now, let's reset them to force explicit choice or assume * implies * everywhere?
                                                        // Usually * companies means access to everything under them.
                                                        // But the UI allows further refinement? 
                                                        // If I select * companies, filteredAgencies will show ALL agencies.
                                                    } else {
                                                        setSelectedCompanyIds([]);
                                                    }
                                                }}
                                                className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
                                            />
                                            <Label htmlFor="company-all" className="font-bold cursor-pointer text-sm">Tout(es)</Label>
                                        </div>
                                        {companies.map(company => (
                                            <div key={company.id} className="flex items-center space-x-2">
                                                <input
                                                    type="checkbox"
                                                    id={`company-${company.id}`}
                                                    checked={selectedCompanyIds.includes(company.id) || selectedCompanyIds.includes('*')}
                                                    disabled={selectedCompanyIds.includes('*')}
                                                    onChange={(e) => {
                                                        const newIds = e.target.checked
                                                            ? [...selectedCompanyIds, company.id]
                                                            : selectedCompanyIds.filter(id => id !== company.id);
                                                        setSelectedCompanyIds(newIds);
                                                        if (!e.target.checked) {
                                                            const relatedAgencyIds = agencies.filter(a => a.companyId === company.id).map(a => a.id);
                                                            setSelectedAgencyIds(prev => prev.filter(id => !relatedAgencyIds.includes(id)));
                                                        }
                                                    }}
                                                    className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
                                                />
                                                <Label htmlFor={`company-${company.id}`} className="font-normal cursor-pointer text-sm">{company.name}</Label>
                                            </div>
                                        ))}
                                    </div>
                                </div>

                                {(selectedCompanyIds.length > 0) && (
                                    <div className="space-y-2">
                                        <Label>Agences</Label>
                                        <div className="grid grid-cols-2 gap-2 border p-2 rounded-md max-h-32 overflow-y-auto">
                                            <div className="flex items-center space-x-2 col-span-2 pb-2 border-b mb-2">
                                                <input
                                                    type="checkbox"
                                                    id="agency-all"
                                                    checked={selectedAgencyIds.includes('*')}
                                                    onChange={(e) => {
                                                        if (e.target.checked) {
                                                            setSelectedAgencyIds(['*']);
                                                        } else {
                                                            setSelectedAgencyIds([]);
                                                        }
                                                    }}
                                                    className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
                                                />
                                                <Label htmlFor="agency-all" className="font-bold cursor-pointer text-sm">Tout(es)</Label>
                                            </div>
                                            {filteredAgencies.map(agency => (
                                                <div key={agency.id} className="flex items-center space-x-2">
                                                    <input
                                                        type="checkbox"
                                                        id={`agency-${agency.id}`}
                                                        checked={selectedAgencyIds.includes(agency.id) || selectedAgencyIds.includes('*')}
                                                        disabled={selectedAgencyIds.includes('*')}
                                                        onChange={(e) => {
                                                            const newIds = e.target.checked
                                                                ? [...selectedAgencyIds, agency.id]
                                                                : selectedAgencyIds.filter(id => id !== agency.id);
                                                            setSelectedAgencyIds(newIds);
                                                            if (!e.target.checked) {
                                                                const relatedSectorIds = sectors.filter(s => s.agencyId === agency.id).map(s => s.id);
                                                                setSelectedSectorIds(prev => prev.filter(id => !relatedSectorIds.includes(id)));
                                                            }
                                                        }}
                                                        className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
                                                    />
                                                    <Label htmlFor={`agency-${agency.id}`} className="font-normal cursor-pointer text-sm">{agency.name}</Label>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {(selectedAgencyIds.length > 0) && (
                                    <div className="space-y-2">
                                        <Label>Secteurs</Label>
                                        <div className="grid grid-cols-2 gap-2 border p-2 rounded-md max-h-32 overflow-y-auto">
                                            <div className="flex items-center space-x-2 col-span-2 pb-2 border-b mb-2">
                                                <input
                                                    type="checkbox"
                                                    id="sector-all"
                                                    checked={selectedSectorIds.includes('*')}
                                                    onChange={(e) => {
                                                        if (e.target.checked) {
                                                            setSelectedSectorIds(['*']);
                                                        } else {
                                                            setSelectedSectorIds([]);
                                                        }
                                                    }}
                                                    className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
                                                />
                                                <Label htmlFor="sector-all" className="font-bold cursor-pointer text-sm">Tout(es)</Label>
                                            </div>
                                            {filteredSectors.map(sector => (
                                                <div key={sector.id} className="flex items-center space-x-2">
                                                    <input
                                                        type="checkbox"
                                                        id={`sector-${sector.id}`}
                                                        checked={selectedSectorIds.includes(sector.id) || selectedSectorIds.includes('*')}
                                                        disabled={selectedSectorIds.includes('*')}
                                                        onChange={(e) => {
                                                            const newIds = e.target.checked
                                                                ? [...selectedSectorIds, sector.id]
                                                                : selectedSectorIds.filter(id => id !== sector.id);
                                                            setSelectedSectorIds(newIds);
                                                        }}
                                                        className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
                                                    />
                                                    <Label htmlFor={`sector-${sector.id}`} className="font-normal cursor-pointer text-sm">{sector.name}</Label>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>

                            <DialogFooter>
                                <DialogClose asChild><Button type="button" variant="outline">Annuler</Button></DialogClose>
                                <Button type="submit" disabled={isSubmitting}>{isSubmitting ? "Enregistrement..." : "Enregistrer"}</Button>
                            </DialogFooter>
                        </form>
                    </DialogContent>
                </Dialog>
            </CardContent>
        </Card>
    );
};


/** Montant saisi (virgule ou point) ; vide ou illisible : null (valeur par défaut de la société). */
const montantOuNul = (v: string): number | null => { const t = v.trim().replace(/\s/g, '').replace(',', '.'); const n = Number(t); return t !== '' && Number.isFinite(n) && n >= 0 ? n : null; };

export default function UsersPage() {
    const { isAdmin } = useData();
    if (!isAdmin) {
        return (
            <Card>
                <CardHeader>
                    <CardTitle>Accès réservé</CardTitle>
                    <CardDescription>La gestion des utilisateurs et des rôles est réservée aux administrateurs.</CardDescription>
                </CardHeader>
            </Card>
        );
    }
    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-2xl font-bold tracking-tight">Gestion des Utilisateurs</h1>
                <p className="text-sm text-muted-foreground">
                    Gérez les utilisateurs et les rôles de votre organisation.
                </p>
            </div>
            <Tabs defaultValue="users" className="w-full">
                <TabsList>
                    <TabsTrigger value="users">Utilisateurs</TabsTrigger>
                    <TabsTrigger value="roles">Rôles</TabsTrigger>
                </TabsList>
                <TabsContent value="users">
                    <UsersSection />
                </TabsContent>
                <TabsContent value="roles">
                    <RolesSection />
                </TabsContent>
            </Tabs>
        </div>
    );
}
