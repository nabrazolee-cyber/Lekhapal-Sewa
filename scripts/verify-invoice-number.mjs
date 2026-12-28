import assert from 'node:assert/strict';
import { businessInitials, incrementInvoiceNumber } from '../src/lib/invoiceNumber.js';
assert.equal(businessInitials('Alternative Business Consultancy Pvt.Ltd'),'ABCPL');
assert.equal(businessInitials('Acme Trading Company'),'ATC');
assert.equal(businessInitials(''),'BIZ');
assert.equal(incrementInvoiceNumber('ABCPL-HO-SI-000001'),'ABCPL-HO-SI-000002');
assert.equal(incrementInvoiceNumber('ABCPL-BR01-SI-000999'),'ABCPL-BR01-SI-001000');
assert.equal(incrementInvoiceNumber('ABCPL-HO-SI-999999'),'ABCPL-HO-SI-1000000');
console.log('Invoice numbering tests passed.');
