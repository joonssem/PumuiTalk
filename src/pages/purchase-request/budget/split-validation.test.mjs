// 모든 예산명과 수량은 합성 자료다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compareConfirmedAmounts, validateSplit } from './split-validation.ts';

test('직접 입력한 분할 금액 합계를 원본 금액과 비교한다', () => {
  assert.deepEqual(compareConfirmedAmounts(301, [100, 201]), { total: 301, error: null });
  assert.match(compareConfirmedAmounts(301, [100, 200]).error, /원본/);
  assert.match(compareConfirmedAmounts(301, [100, null]).error, /입력/);
  assert.equal(compareConfirmedAmounts(null, [0, 10]).total, 10);
  assert.match(compareConfirmedAmounts(null, [Number.MAX_SAFE_INTEGER, 1]).error, /범위/);
});

test('합성 분할 수량이 원래 수량과 같으면 적용할 수 있다', () => {
  assert.deepEqual(validateSplit(5, [{ budgetName: '교구비', quantity: '2' }, { budgetName: '운영비', quantity: '3' }]), { valid: true, total: 5, errors: [] });
});
test('부족·초과 합계와 이름 누락을 안내한다', () => {
  const result = validateSplit(5, [{ budgetName: '', quantity: '2' }, { budgetName: '운영비', quantity: '2' }]);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => /예산명/.test(e)));
  assert.ok(result.errors.some(e => /합계/.test(e)));
  assert.equal(validateSplit(1, [{ budgetName: '교구비', quantity: '2' }]).valid, false);
});
test('잘린 수량, 0, 소수, 안전 범위 초과와 미확인 원 수량은 적용하지 않는다', () => {
  for (const quantity of ['', '0', '1.5', '9007199254740992']) assert.equal(validateSplit(2, [{ budgetName: '교구비', quantity }]).valid, false);
  assert.equal(validateSplit(null, [{ budgetName: '교구비', quantity: '1' }]).valid, false);
  assert.equal(validateSplit(2, []).valid, false);
});
