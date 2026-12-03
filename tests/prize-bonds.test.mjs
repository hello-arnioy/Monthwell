import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bondDigits, prizeBondCandidates } from '../public/prize-bonds.js';
import { matchPrizeBondDraws, prizeBondDraws } from '../public/prize-bond-draws.js';

test('Recognizes Bengali and Latin bond numbers without losing leading zeroes', () => {
  assert.equal(bondDigits(' ০১২৩৪৫৬ '), '0123456');
  assert.deepEqual(prizeBondCandidates('কখ ০০১২৩৪৫\n100 Taka\nAB-0 1 2 3 4 5 6\n12345678'), [
    { series: 'কখ', serial: '0012345' },
    { series: 'AB', serial: '0123456' },
  ]);
});


test('Reads a series printed next to or directly above a Bengali number', () => {
  assert.deepEqual(prizeBondCandidates('ক খ ০৯২৩২৮৩\n০০৯১৯২৮'), [
    { series: 'কখ', serial: '0923283' }, { series: '', serial: '0091928' },
  ]);
  assert.deepEqual(prizeBondCandidates('খগ\n০০১২৩৪৫\nনম্বর: 0012345'), [{ series: 'খগ', serial: '0012345' }]);
  assert.deepEqual(prizeBondCandidates('Prize bond No: 0012345'), [{ series: '', serial: '0012345' }]);
});

test('Checks complete official draws by number and preserves draw and prize details', () => {
  assert.deepEqual(prizeBondDraws.map(draw => draw.number), [125, 124, 123, 122, 121, 120, 119, 118]);
  for (const draw of prizeBondDraws) {
    assert.equal(draw.winners.length, 46);
    assert.equal(new Set(draw.winners).size, 46);
    assert(draw.winners.every(number => /^\d{7}$/.test(number)));
    assert.match(draw.source, /^https:\/\/www\.bb\.org\.bd\/investfacility\/prizebond\//);
  }
  assert.deepEqual(matchPrizeBondDraws('0923283', [prizeBondDraws[0]]), [{
    number: '0923283', draw: 125, date: '2026-11-01', source: prizeBondDraws[0].source, tier: 'First prize', amount: 600000,
  }]);
  assert.equal(matchPrizeBondDraws('0891956', [prizeBondDraws[0]])[0].tier, 'Third prize');
  assert.equal(matchPrizeBondDraws('0050418', [prizeBondDraws[1]])[0].tier, 'Fifth prize');
  assert.deepEqual(matchPrizeBondDraws('923283'), []);
  assert.deepEqual(matchPrizeBondDraws('0923283', [prizeBondDraws[1]]), []);
});
