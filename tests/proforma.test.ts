// Référence des proformas (hors numérotation des factures) : npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { numeroProforma } from '../src/lib/billing/proforma';
import { referenceFacture } from '../src/lib/billing/reference';

test('référence de proforma : PRO-AAAAMM-XXXXXX, tirée au hasard ; affichage numéro > proforma > identifiant', () => {
    assert.equal(numeroProforma(new Date(2026, 11, 1), () => 0), 'PRO-202612-222222');
    assert.match(numeroProforma(), /^PRO-\d{6}-[2-9A-HJKMNP-Z]{6}$/);
    assert.notEqual(numeroProforma(), numeroProforma());
    assert.equal(referenceFacture({ id: 'abcdefgh', invoiceNumber: 'ZEN-2026-0001', proformaNumber: 'PRO-202612-AAAAAA' }), 'ZEN-2026-0001');
    assert.equal(referenceFacture({ id: 'abcdefgh', proformaNumber: 'PRO-202612-AAAAAA' }), 'PRO-202612-AAAAAA');
    assert.equal(referenceFacture({ id: 'abcdefgh' }), 'Proforma abcdef');
});
