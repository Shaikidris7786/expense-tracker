import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAmount, formatINR } from '../../src/money.js';

test('parseAmount accepts plain, grouped, symbol and decimal input', () => {
  assert.equal(parseAmount('500'), 50000);
  assert.equal(parseAmount('1,250'), 125000);
  assert.equal(parseAmount('₹ 500'), 50000);
  assert.equal(parseAmount('1250.5'), 125050);
  assert.equal(parseAmount('1,00,000.25'), 10000025);
  assert.equal(parseAmount('  42 '), 4200);
});

test('parseAmount rejects invalid input', () => {
  for (const bad of ['', 'abc', '0', '0.00', '-20', '1.234', '12a', '1..2'])
    assert.equal(parseAmount(bad), null, bad);
});

test('formatINR uses Indian grouping and hides zero paise', () => {
  assert.equal(formatINR(10000000), '₹1,00,000');
  assert.equal(formatINR(125050), '₹1,250.50');
  assert.equal(formatINR(0), '₹0');
  assert.equal(formatINR(-250000), '−₹2,500');
});
