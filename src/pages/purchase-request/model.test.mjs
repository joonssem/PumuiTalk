// 모든 입력은 합성 자료다.
import test from 'node:test';
import { evaluateExportSelection } from '../../domain/approval/review.ts';
import { buildApprovalExportWorkbook } from '../../export/approval-data.ts';
import { applyShippingConfirmations, confirmShippingFee } from '../../domain/shipping/index.ts';
import { buildPurchaseMessage, parsePurchaseMessage } from '../../messenger/index.ts';
import { createPurchaseDraftStore } from '../../storage/purchase-draft.ts';
import { assignBudget, clearBudgetSplit, countableItems, splitItemByBudget } from '../../domain/budget/index.ts';
import assert from 'node:assert/strict';
import { buildPurchasePreview, createManualItem, editItem, filterItems, selectDraftItems } from './model.ts';

test('직접 등록한 합성 품목을 수정하면 확인 상태와 계산값이 갱신된다', () => {
  const item = createManualItem('gmarket', '합성 연필');
  const edited = editItem(item, { quantity: 2, discountedUnitPrice: 1500 });
  assert.equal(edited.calculatedAmount, 3000);
  assert.equal(edited.priceVerified, false);
  assert.equal(edited.shippingFeeConfirmed, false);
});
test('검색과 쇼핑몰 및 선택 필터를 함께 적용한다', () => {
  const a = createManualItem('gmarket', '합성 연필');
  const b = { ...createManualItem('yes24', '합성 도서'), selected: false };
  assert.deepEqual(filterItems([a, b], '도서', 'yes24', 'all').map(i => i.id), [b.id]);
  assert.deepEqual(filterItems([a, b], '', 'all', 'selected').map(i => i.id), [a.id]);
});

test('미리보기는 선택된 유효 품목만 표시하고 미확인 금액을 보존한다', () => {
  const a = { ...createManualItem('gmarket', '합성 연필'), quantity: 2, discountedUnitPrice: 500, calculatedAmount: 1000 };
  const b = { ...createManualItem('yes24', '합성 도서'), quantity: null };
  const hidden = { ...createManualItem('gmarket', '제외 품목'), selected: false };
  const preview = buildPurchasePreview('수업 준비', [a, b, hidden]);
  assert.match(preview, /^\(품의\) 수업 준비/);
  assert.match(preview, /수량 2개 · 단가 500원\(확인 전\) · 상품금액 1,000원\(확인 전\)/);
  assert.match(preview, /수량 미확인 · 단가 미확인 · 상품금액 미확인/);
  assert.doesNotMatch(preview, /미확인\(확인 전\)/);
  assert.match(preview, /미확인 상품금액 1개/);
  assert.doesNotMatch(preview, /제외 품목/);
});

test('확인된 금액에는 표시를 붙이지 않고 합계에 포함된 확인 전 금액의 품목 수를 밝힌다', () => {
  const priced = (name, verified) => ({
    ...createManualItem('gmarket', name), quantity: 1, discountedUnitPrice: 1000, calculatedAmount: 1000, ...verified,
  });
  const byShop = priced('합성 소계 대조', { priceVerified: true });
  const byUser = priced('합성 담당자 확인', { userVerified: true });
  const pendingA = priced('합성 확인 전 A', {});
  const pendingB = priced('합성 확인 전 B', {});
  const missing = { ...createManualItem('yes24', '합성 금액 없음'), quantity: 1 };

  const allConfirmed = buildPurchasePreview('수업 준비', [byShop, byUser]);
  assert.doesNotMatch(allConfirmed, /확인 전/);
  assert.match(allConfirmed, /상품금액 합계 2,000원\n배송비 별도$/);

  const mixed = buildPurchasePreview('수업 준비', [byShop, pendingA, pendingB, missing]);
  assert.match(mixed, /합성 소계 대조 \[G마켓\]\n수량 1개 · 단가 1,000원 · 상품금액 1,000원/);
  assert.equal((mixed.match(/1,000원\(확인 전\)/g) ?? []).length, 4);
  // 미확인 금액은 합계에 넣지 않고 따로 센다. 확인 전 금액은 합계에 포함되므로 품목 수를 밝힌다.
  assert.match(mixed, /확인 가능한 상품금액 합계 3,000원 \(확인 전 금액 2개 포함\)\n미확인 상품금액 1개 · 배송비 별도/);
});

test('수정으로 확인 상태가 풀린 품목은 다시 확인 전으로 표시된다', () => {
  const verified = { ...createManualItem('gmarket', '합성 지우개'), quantity: 1, discountedUnitPrice: 300, calculatedAmount: 300, userVerified: true };
  assert.doesNotMatch(buildPurchasePreview('', [verified]), /확인 전/);
  const edited = editItem(verified, { quantity: 2 });
  assert.match(buildPurchasePreview('', [edited]), /상품금액 600원\(확인 전\)[\s\S]*합계 600원 \(확인 전 금액 1개 포함\)/);
});

// 합성 자료로 금액 재확인, 집계, 분할 해제 후 미리보기를 검증한다.
test('분할 원본은 메시지 합계에서 제외하고 해제하면 원래 수량을 복원한다', () => {
  const original = { ...createManualItem('gmarket', '합성 세트'), quantity: 3, calculatedAmount: 1000 };
  const allocations = [
    { budget: { id: 'a', name: '학급 운영비' }, quantity: 1 },
    { budget: { id: 'b', name: '교육활동비' }, quantity: 2 },
  ];
  assert.equal(splitItemByBudget([original], original.id, allocations).needsConfirmation, true);
  const confirmed = splitItemByBudget([original], original.id, allocations.map((row, index) => ({ ...row, confirmedAmount: index === 0 ? 300 : 700 })));
  assert.equal(confirmed.ok, true);
  const preview = buildPurchasePreview('수업 준비', countableItems(confirmed.items));
  assert.match(preview, /예산 학급 운영비/);
  assert.match(preview, /예산 교육활동비/);
  assert.match(preview, /합계 1,000원/);
  assert.equal((preview.match(/합성 세트/g) ?? []).length, 2);
  const restored = clearBudgetSplit(confirmed.items, original.id);
  assert.equal(restored.ok, true);
  assert.match(buildPurchasePreview('', countableItems(restored.items)), /수량 3개/);
});

test('저장·복구한 요청번호와 예산 분할 품목으로 V1 메시지를 왕복한다', () => {
  const item = { ...createManualItem('gmarket', '합성 세트'), quantity: 2, discountedUnitPrice: 500, calculatedAmount: 1000, priceSource: 'user' };
  const split = splitItemByBudget([item], item.id, [
    { budget: { id: 'a', name: '학급 운영비' }, quantity: 1 },
    { budget: { id: 'b', name: '교육활동비' }, quantity: 1 },
  ]);
  assert.equal(split.ok, true);
  const map = new Map();
  const store = createPurchaseDraftStore({ getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, value) });
  const requestNumber = 'PT-synthetic-roundtrip';
  assert.equal(store.save({ items: split.items, purpose: '수업 준비', recentBudgets: [], favoriteBudgets: [], requestNumber }).status, 'saved');
  const restored = store.load();
  assert.equal(restored.status, 'loaded');
  const draft = restored.draft;
  const result = buildPurchaseMessage({ purpose: draft.purpose, requestId: draft.requestNumber, items: countableItems(draft.items).filter(row => row.selected), shippingGroups: [] });
  assert.equal(result.ok, true);
  assert.match(result.text, /PT-synthetic-roundtrip/);
  assert.equal((result.text.match(/합성 세트/g) ?? []).length, 2);
  assert.equal(parsePurchaseMessage(result.text).status, 'parsed');
});

test('복구한 배송비는 그룹당 한 번 반영하고 선택을 바꾸면 합계에서 제외한다', () => {
  const items = ['합성 연필', '합성 지우개'].map(name => ({ ...createManualItem('gmarket', name), shippingGroupId: 'g' }));
  const group = { id: 'g', shop: 'gmarket', seller: null, itemIds: items.map(item => item.id), displayedFee: 3000, expectedFee: 3000, freeShippingThreshold: null, confirmedFee: null, confirmedAt: null, budgetId: null };
  const groups = [group];
  const confirmed = confirmShippingFee(groups, items, [], { groupId: group.id, fee: 3000, confirmedAt: '2026-01-01T00:00:00Z' });
  assert.equal(confirmed.ok, true);
  const memory = new Map();
  const store = createPurchaseDraftStore({ getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) });
  assert.equal(store.save({ items, shippingGroups: groups, shippingConfirmations: confirmed.confirmations, purpose: '수업 준비', requestNumber: 'PT-shipping-test', recentBudgets: [], favoriteBudgets: [] }).status, 'saved');
  const { draft } = store.load();
  const build = rows => buildPurchaseMessage({ items: rows.filter(row => row.selected), shippingGroups: applyShippingConfirmations(draft.shippingGroups, rows, draft.shippingConfirmations), purpose: draft.purpose, requestId: draft.requestNumber });
  const same = build(draft.items);
  assert.equal(same.ok, true);
  assert.equal(same.message.shippingGroups.length, 1);
  assert.equal(same.message.shippingGroups[0].fee.value, 3000);
  const changed = build(draft.items.map((item, index) => index === 0 ? { ...item, selected: false } : item));
  assert.equal(changed.ok, true);
  assert.equal(changed.message.shippingGroups[0].fee.status, 'unconfirmed');
});

test('선택 부서는 초안에서 복구해 V1으로 전송하고 별도 출력 열에 담는다', () => {
  const item = createManualItem('gmarket', '합성 학급용품');
  const values = new Map();
  const storage = createPurchaseDraftStore({ getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) });
  const draft = { items: [item], purpose: '합성 준비', recentBudgets: [], favoriteBudgets: [], requestNumber: 'PT-department-e2e', requestDepartment: 'grade-2' };
  assert.equal(storage.save(draft).status, 'saved');
  const restored = storage.load();
  assert.equal(restored.status, 'loaded');
  const built = buildPurchaseMessage({ purpose: restored.draft.purpose, requestId: restored.draft.requestNumber, requestDepartment: restored.draft.requestDepartment, items: restored.draft.items, shippingGroups: [] });
  assert.equal(built.ok, true);
  const parsed = parsePurchaseMessage(built.text);
  assert.equal(parsed.status, 'parsed');
  const versions = [{ versionId: 'synthetic', requestId: parsed.message.requestId, status: 'new', message: parsed.message, receivedAt: null }];
  const review = evaluateExportSelection(versions, [{ versionId: 'synthetic', itemNumbers: [1] }]);
  const exported = buildApprovalExportWorkbook(review, versions);
  assert.equal(exported.ok, true);
  const [headers, row] = exported.workbook.sheets[0].rows;
  assert.equal(row[headers.indexOf('요청 부서')], '2학년');
  assert.equal(row[headers.indexOf('요청자')], '미확인');
});
test('선택한 분석 품목의 예산을 지정하면 담는 품목에 예산이 남는다', () => {
  const selected = createManualItem('yes24', '합성 도서');
  const excluded = { ...createManualItem('yes24', '합성 제외 품목'), selected: false };
  const nameless = createManualItem('yes24', ' ');
  const drafts = [selected, excluded, nameless];
  const ids = selectDraftItems(drafts).map(item => item.id);
  const budget = { id: 'synthetic-budget', name: '합성 예산' };
  const assigned = assignBudget(drafts, ids, budget);
  assert.ok(assigned.ok);
  assert.deepEqual(selectDraftItems(assigned.items).map(item => [item.id, item.budgetId, item.budgetName]),
    [[selected.id, budget.id, budget.name]]);
  assert.equal(assigned.items[1].budgetId, null);
  assert.equal(assigned.items[2].budgetId, null);
  assert.equal(selected.budgetId, null);
});
