// 저장하지 않은 변경이 있을 때만 나가기 전에 묻는지 확인한다. 입력은 합성 자료다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createPurchaseDraftStore } from '../../storage/purchase-draft.ts';
import { createManualItem } from './model.ts';
import { draftFingerprint, hasUnsavedChanges, watchLeave } from './unsaved.ts';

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
