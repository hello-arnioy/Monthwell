import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bondDigits, prizeBondCandidates } from '../public/prize-bonds.js';

test('Recognizes Bengali and Latin bond numbers without losing leading zeroes', () => {
  assert.equal(bondDigits(' ০১২৩৪৫৬ '), '0123456');
  assert.deepEqual(prizeBondCandidates('কখ ০০১২৩৪৫\n100 Taka\nAB-0 1 2 3 4 5 6\n12345678'), [
    { series: 'কখ', serial: '0012345' },
    { series: 'AB', serial: '0123456' },
  ]);
});
