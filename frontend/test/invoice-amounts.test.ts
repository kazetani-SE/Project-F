import {test} from 'node:test';
import assert from 'node:assert/strict';
import {lineAmountCents, moneyCents, validDecimal} from '../src/pages/finance/expenses/utils/invoiceAmounts.ts';

test('reconciles a multi-item invoice with fractional quantities exactly', () => {
    const cents = lineAmountCents('2','100000')! + lineAmountCents('3','50000')! + lineAmountCents('0.5','160000')!;
    assert.equal(cents,moneyCents('430000'));
    assert.equal(lineAmountCents('0.5','0.01'),1);
    assert.equal(lineAmountCents('0.1','0.1'),1);
});
test('rejects missing, invalid, excessive precision and overflowing amounts', () => {
    for(const qty of ['', '0', '-1', '1.001','NaN']) assert.equal(lineAmountCents(qty,'100'),null);
    assert.equal(lineAmountCents('1',''),null);
    assert.equal(lineAmountCents('99999999.99','9999999999999.99'),null);
    assert.equal(moneyCents('0'),0);
    assert.equal(moneyCents(''),null);
    assert.equal(validDecimal('0.01',8,true),true);
});
