// 화면 사이의 의존 방향을 확인한다. 품의 관리와 데모는 구매 요청 화면 모듈에 기대지 않는다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const read = path => fs.readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('품의 관리와 합성 데모는 구매 요청 화면 모듈을 import하지 않는다', () => {
  for (const path of [
    'src/app/approval-demo.ts',
    'src/pages/approval-management/cart-comparison/CartComparison.tsx',
    'src/pages/approval-management/ApprovalManagement.tsx',
  ]) {
    assert.doesNotMatch(read(path), /from ['"][^'"]*purchase-request\//, path);
  }
});
