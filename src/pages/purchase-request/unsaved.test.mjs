// 저장하지 않은 변경이 있을 때만 나가기 전에 묻는지 확인한다. 입력은 합성 자료다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createPurchaseDraftStore } from '../../storage/purchase-draft.ts';
import { createManualItem } from './model.ts';
import { appendPendingSaveHint, draftFingerprint, hasPendingImportWork, hasUnsavedChanges, shouldWarnBeforeLeave, watchLeave } from './unsaved.ts';

const empty = () => ({ items: [], purpose: '', recentBudgets: [], favoriteBudgets: [], requestNumber: 'PT-a', requestDepartment: null, shippingGroups: [], shippingConfirmations: [], shippingDeferrals: [] });

test('저장할 내용이 없으면 경고하지 않는다', () => {
  assert.equal(hasUnsavedChanges(empty(), null), false);
  assert.equal(hasUnsavedChanges({ ...empty(), purpose: '  ' }, null), false);
  // 저장한 뒤 목록을 모두 비운 경우도 잃을 내용이 없다.
  const saved = draftFingerprint({ ...empty(), items: [createManualItem('gmarket', '합성')] });
  assert.equal(hasUnsavedChanges(empty(), saved), false);
});

test('품목·구매 목적·요청 부서를 저장하지 않았으면 경고한다', () => {
  const item = createManualItem('gmarket', '합성');
  assert.equal(hasUnsavedChanges({ ...empty(), items: [item] }, null), true);
  assert.equal(hasUnsavedChanges({ ...empty(), purpose: '합성 목적' }, null), true);
  assert.equal(hasUnsavedChanges({ ...empty(), requestDepartment: 'grade-1' }, null), true);
});

test('저장한 내용 그대로면 경고하지 않고, 고치면 다시 경고한다', () => {
  const draft = { ...empty(), items: [createManualItem('gmarket', '합성')], purpose: '합성 목적' };
  const values = new Map();
  const store = createPurchaseDraftStore({ getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) });
  assert.equal(store.save(draft).status, 'saved');
  const saved = draftFingerprint(draft);
  assert.equal(hasUnsavedChanges(draft, saved), false);
  // 다시 불러온 초안도 같은 내용이면 저장된 상태다.
  const restored = store.load().draft;
  assert.equal(hasUnsavedChanges(restored, draftFingerprint(restored)), false);
  assert.equal(hasUnsavedChanges({ ...draft, purpose: '다른 목적' }, saved), true);
  assert.equal(hasUnsavedChanges({ ...draft, items: [{ ...draft.items[0], selected: false }] }, saved), true);
});

test('변경이 있을 때만 beforeunload를 듣고 정리하면 해제한다', () => {
  const listeners = new Set();
  const target = { addEventListener: (_, handler) => listeners.add(handler), removeEventListener: (_, handler) => listeners.delete(handler) };
  watchLeave(target, false)?.();
  assert.equal(listeners.size, 0);
  const stop = watchLeave(target, true);
  assert.equal(listeners.size, 1);
  let prevented = false;
  const event = { preventDefault() { prevented = true; }, returnValue: undefined };
  [...listeners][0](event);
  assert.equal(prevented, true);
  assert.equal(event.returnValue, '');
  stop();
  assert.equal(listeners.size, 0);
});

test('담기 전 원문이나 분석 결과가 남아 있으면 저장된 목록과 별개로 이탈 경고 대상이다', () => {
  const savedDraft = { ...empty(), items: [createManualItem('gmarket', '합성 저장 품목')] };
  const savedPrint = draftFingerprint(savedDraft);
  // 저장된 목록만 있고 담기 전 작업이 없으면 경고하지 않는다.
  assert.equal(hasPendingImportWork('', 0), false);
  assert.equal(hasPendingImportWork('   ', 0), false);
  assert.equal(shouldWarnBeforeLeave(savedDraft, savedPrint, { raw: '', draftCount: 0 }), false);
  // 원문만 있어도 경고한다.
  assert.equal(hasPendingImportWork('합성 장바구니 원문', 0), true);
  assert.equal(shouldWarnBeforeLeave(empty(), null, { raw: '합성 장바구니 원문', draftCount: 0 }), true);
  assert.equal(shouldWarnBeforeLeave(savedDraft, savedPrint, { raw: '합성 장바구니 원문', draftCount: 0 }), true);
  // 담기 전 분석 결과만 있어도 경고한다.
  assert.equal(hasPendingImportWork('', 2), true);
  assert.equal(shouldWarnBeforeLeave(savedDraft, savedPrint, { raw: '', draftCount: 2 }), true);
});

test('초안 저장 안내에 담기 전 작업 미저장 안내를 덧붙인다', () => {
  const base = '이 브라우저에 초안을 저장했습니다.';
  assert.equal(appendPendingSaveHint(base, { raw: '', draftCount: 0 }), base);
  const withDrafts = appendPendingSaveHint(base, { raw: '합성 원문', draftCount: 3 });
  assert.match(withDrafts, /담기 전 분석 결과 3개는 초안에 저장되지 않습니다/);
  assert.match(withDrafts, /먼저 목록에 담아 주세요/);
  const withRawOnly = appendPendingSaveHint(base, { raw: '합성 원문', draftCount: 0 });
  assert.match(withRawOnly, /붙여넣은 원문은 초안에 저장되지 않습니다/);
  assert.match(withRawOnly, /‘① 담기’에서 먼저 목록에 담아 주세요/);
});
