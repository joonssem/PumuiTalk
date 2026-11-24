import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { analyzeCart } from '../../src/parsers/index.ts';

const fixtures = [
  ['gmarket', 'gmarket-001.txt', 12],
  ['iscreammall', 'iscreammall-001.txt', 7],
  ['elevenst', 'elevenst-001.txt', 7],
  ['yes24', 'yes24-001.txt', 10],
];

for (const [shop, file, count] of fixtures) {
  test(`${shop} 실제 원본의 상품 후보 행 수`, async (t) => {
    let raw;
    try {
      raw = await readFile(new URL(`../fixtures/${file}`, import.meta.url), 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      t.skip('실제 원본 미제공');
      return;
    }

    const context = { importBatchId: `fixture-${shop}`, importedAt: '2026-01-01T00:00:00Z' };
    const result = analyzeCart(raw, context, shop);
    assert.equal(result.shop, shop);
    assert.equal(result.parsed?.items.length, count);
  });
}
