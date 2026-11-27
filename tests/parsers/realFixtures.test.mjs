import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { analyzeCart } from '../../src/parsers/index.ts';

// 행 수는 2026-11-25에 확인한 실제 복사본 기준이다.
const fixtures = [
  ['gmarket', 'gmarket-001.txt', 7],
  ['iscreammall', 'iscreammall-001.txt', 5],
  ['elevenst', 'elevenst-001.txt', 11],
  ['yes24', 'yes24-001.txt', 10],
  // 합계까지 복사한 두 번째 원본. 첫 구역의 앞부분은 복사되지 않았다. Git에 올리지 않는 경로에 둔다.
  ['yes24', 'private/yes24-002.txt', 22, 'yes24-002'],
  // 여러 업체와 옵션 행이 섞인 2026-11-26 원본. 대화에 붙여넣은 글이라 Git에 올리지 않는다.
  ['gmarket', 'private/gmarket-002.txt', 167, 'gmarket-002'],
];

async function readOptional(path) {
  try {
    return await readFile(new URL(`../fixtures/${path}`, import.meta.url), 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

for (const [shop, file, count, key = shop] of fixtures) {
  test(`${key} 실제 원본의 자동 판별과 상품 후보 행`, async (t) => {
    const raw = await readOptional(file);
    if (raw === null) {
      t.skip('실제 원본 미제공');
      return;
    }

    const context = { importBatchId: `fixture-${shop}`, importedAt: '2026-01-01T00:00:00Z' };
    const result = analyzeCart(raw, context);
    assert.equal(result.shop, shop);
    assert.equal(result.parsed?.items.length, count);

    // 행별 [수량, 상품금액, 표시 배송비, 무료 기준]. 원본에서 나온 값이라 Git에 올리지 않는 파일에 둔다.
    const expected = await readOptional('private/expected.json');
    if (expected !== null && JSON.parse(expected)[key] !== undefined) {
      assert.deepEqual(
        result.parsed.items.map((i) => [i.quantity, i.calculatedAmount, i.displayedShippingFee, i.freeShippingThreshold]),
        JSON.parse(expected)[key],
      );
    }
  });
}
