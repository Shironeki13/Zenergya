// Droits par module et sous-module (calcul pur) : npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aAcces, accesRoute, basculerModule, etatModule, normaliserModules, resumeModules, sousModuleDeRoute } from '../src/lib/modules';

test('anciens droits convertis sans perte ; pilotage ajouté aux listes anciennes ou vides', () => {
    assert.deepEqual(normaliserModules(['contracts', 'billing']).sort(), ['clients', 'compteurs', 'facturation', 'pilotage']);
    assert.deepEqual(normaliserModules([]), ['pilotage']);
    assert.deepEqual(normaliserModules(['facturation.manuelle', 'inconnu']), ['facturation.manuelle']);
    assert.deepEqual(normaliserModules(['settings']).sort(), ['parametrage', 'pilotage']);
});

test('adresse → sous-module (la route la plus précise) ; administration ; pages ouvertes', () => {
    assert.deepEqual(sousModuleDeRoute('/billing'), { module: 'facturation', sous: 'manuelle' });
    assert.deepEqual(sousModuleDeRoute('/billing/batch'), { module: 'facturation', sous: 'groupee' });
    assert.deepEqual(sousModuleDeRoute('/billing/suivi'), { module: 'pilotage', sous: 'suivi' });
    assert.deepEqual(sousModuleDeRoute('/clients/tiers/x'), { module: 'clients', sous: 'tiers' });
    assert.deepEqual(sousModuleDeRoute('/clients/abc'), { module: 'clients', sous: 'clients' });
    assert.deepEqual(sousModuleDeRoute('/contracts/library'), { module: 'clients', sous: 'contratheque' });
    assert.deepEqual(sousModuleDeRoute('/invoices/123'), { module: 'facturation', sous: 'factures' });
    assert.equal(sousModuleDeRoute('/users'), 'admin');
    assert.equal(sousModuleDeRoute('/dashboard'), null);
});

test('accès : module entier, sous-module seul, administrateur ; anciens droits', () => {
    const seulManuelle = ['facturation.manuelle'];
    assert.equal(accesRoute('/billing', seulManuelle, false), true);
    assert.equal(accesRoute('/billing/batch', seulManuelle, false), false);
    assert.equal(accesRoute('/credit-notes', seulManuelle, false), false);
    assert.equal(accesRoute('/billing/anything-new', ['facturation'], false), true);
    assert.equal(accesRoute('/users', ['facturation'], false), false);
    assert.equal(accesRoute('/users', [], true), true);
    assert.equal(accesRoute('/dashboard', [], false), true);
    assert.equal(accesRoute('/meters', ['billing'], false), true);              // ancien « Facturation et compteurs »
    assert.equal(accesRoute('/billing/budgets', ['billing'], false), true);     // pilotage ouvert aux anciens droits
    assert.equal(accesRoute('/billing/budgets', ['facturation'], false), false);
    assert.equal(aAcces(['facturation.avoirs'], 'facturation'), true);           // une partie du module
    assert.equal(aAcces(['facturation.avoirs'], 'facturation', 'manuelle', 'groupee'), false);
    assert.equal(aAcces(['facturation.groupee'], 'facturation', 'manuelle', 'groupee'), true);
});

test('cases : module entier, partiel ; cocher, décocher, compléter un module', () => {
    let m: string[] = ['facturation'];
    assert.equal(etatModule(m, 'facturation'), 'tout');
    m = basculerModule(m, 'facturation', 'avoirs', false);
    assert.equal(etatModule(m, 'facturation'), 'partiel');
    assert.ok(!m.includes('facturation.avoirs') && m.includes('facturation.manuelle'));
    m = basculerModule(m, 'facturation', 'avoirs', true);
    assert.deepEqual(m, ['facturation']);
    m = basculerModule(m, 'facturation', null, false);
    assert.equal(etatModule(m, 'facturation'), 'rien');
    m = basculerModule(['achats'], 'clients', 'contrats', true);
    assert.deepEqual(m.sort(), ['achats', 'clients.contrats']);
    assert.equal(resumeModules(m), 'Clients et contrats : Contrats · Achats');
    assert.equal(resumeModules([]), 'Pilotage');
});
