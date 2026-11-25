import assert from 'node:assert/strict';
import test from 'node:test';
import { createManualItem } from '../../src/pages/purchase-request/model.ts';
import { createPurchaseDraftStore, PURCHASE_DRAFT_KEY } from '../../src/storage/purchase-draft.ts';

function fixture() {
  const data = new Map();
  const adapter = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
  const parent = { ...createManualItem('yes24', '합성 도서'), id: 'parent', quantity: 2 };
  const child = { ...parent, id: 'child', parentItemId: parent.id, quantity: 1, budgetId: 'b', budgetName: '합성 예산' };
  const budget = { id: 'b', name: '합성 예산' };
  const draft = { items: [parent, child], purpose: '합성 목적', recentBudgets: [budget], favoriteBudgets: [budget], requestNumber: 'TEST-01' };
  return { data, store: createPurchaseDraftStore(adapter), draft };
}

test('분할 원본과 분할 행을 포함해 저장하고 임시 분석 데이터는 제외한다', () => {
  const { data, store, draft } = fixture();
  assert.deepEqual(store.load(), { status: 'empty' });
  const input = { ...draft, raw: '원문', analysis: { items: ['임시 분석 품목'] } };
  assert.deepEqual(store.save(input), { status: 'saved' });
  assert.deepEqual(JSON.parse(data.get(PURCHASE_DRAFT_KEY)), { version: 1, draft });
  assert.deepEqual(store.load(), { status: 'loaded', draft });
});

test('구 초안을 열고 선택한 요청 부서 및 표시 안 함을 복구한다', () => {
  const { data, store, draft } = fixture();
  data.set(PURCHASE_DRAFT_KEY, JSON.stringify({ version: 1, draft }));
  assert.deepEqual(store.load(), { status: 'loaded', draft });
  for (const requestDepartment of ['grade-1', null]) {
    const next = { ...draft, requestDepartment };
    assert.deepEqual(store.save(next), { status: 'saved' });
    assert.deepEqual(store.load(), { status: 'loaded', draft: next });
  }
});

test('지원하지 않는 요청 부서는 저장을 거부하고 저장 내용은 손상으로 표시한다', () => {
  const { data, store, draft } = fixture();
  store.save(draft);
  const invalid = { ...draft, requestDepartment: 'synthetic-invalid' };
  assert.deepEqual(store.save(invalid), { status: 'invalid-draft' });
  assert.deepEqual(store.load(), { status: 'loaded', draft });
  data.set(PURCHASE_DRAFT_KEY, JSON.stringify({ version: 1, draft: invalid }));
  assert.deepEqual(store.load(), { status: 'corrupt' });
});

test('손상 JSON, 잘못된 구조와 지원하지 않는 버전을 구분한다', () => {
  const { data, store, draft } = fixture();
  for (const raw of ['{', '{"version":1}', JSON.stringify({ version: 1, draft: { ...draft, items: [{}] } })]) {
    data.set(PURCHASE_DRAFT_KEY, raw);
    assert.equal(store.load().status, 'corrupt');
  }
  data.set(PURCHASE_DRAFT_KEY, '{"version":2}');
  assert.deepEqual(store.load(), { status: 'unsupported-version', version: 2 });
});

test('스토리지 접근 및 쓰기 오류를 상태로 반환한다', () => {
  const { draft } = fixture();
  const denied = createPurchaseDraftStore(() => { throw new DOMException('거부', 'SecurityError'); });
  assert.deepEqual(denied.load(), { status: 'storage-error', reason: 'permission' });
  assert.deepEqual(denied.save(draft), { status: 'storage-error', reason: 'permission' });
  const full = createPurchaseDraftStore({
    getItem: () => null, setItem() { throw new DOMException('초과', 'QuotaExceededError'); },
  });
  assert.deepEqual(full.save(draft), { status: 'storage-error', reason: 'quota' });
});

test('배송 그룹의 0원과 미확인을 구분해 복구하고 알 수 없는 필드는 저장하지 않는다', () => {
  const { store, draft } = fixture();
  const group = { id: 'g', shop: 'yes24', seller: null, itemIds: ['parent'], displayedFee: 3000, expectedFee: null, freeShippingThreshold: null, confirmedFee: 0, confirmedAt: '2026-01-01T00:00:00Z', budgetId: null };
  const confirmation = { groupId: group.id, fee: 0, budgetId: null, confirmedAt: group.confirmedAt, basis: '합성 확인 근거' };
  assert.equal(store.save({ ...draft, shippingGroups: [{ ...group, raw: '원문' }], shippingConfirmations: [{ ...confirmation, raw: '원문' }] }).status, 'saved');
  const loaded = store.load();
  assert.deepEqual(loaded.draft.shippingGroups, [group]);
  assert.deepEqual(loaded.draft.shippingConfirmations, [confirmation]);
  assert.equal(store.save({ ...draft, shippingGroups: [{ ...group, confirmedFee: -1 }] }).status, 'invalid-draft');
});
