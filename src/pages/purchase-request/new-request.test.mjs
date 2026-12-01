// 모든 입력은 합성 자료다. '새 요청' 버튼의 확인·저장 규칙을 확인한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createPurchaseDraftStore, PURCHASE_DRAFT_KEY } from '../../storage/purchase-draft.ts';
import { createManualItem } from './model.ts';
import { clearInputConfirmMessage, replaceAnalysisConfirmMessage, requestNewDraft } from './new-request.ts';

const A = { id: 'b-a', name: '합성 예산A' };
const B = { id: 'b-b', name: '합성 예산B' };
const current = () => ({
  items: [createManualItem('gmarket', '합성 지난 품목')], purpose: '합성 지난 목적',
  recentBudgets: [A], favoriteBudgets: [B], requestNumber: 'PT-old', requestDepartment: 'grade-2',
  shippingGroups: [], shippingConfirmations: [{ groupId: 'g', fee: 0, budgetId: null, confirmedAt: 'x', basis: 'x' }],
});

function memory(initial, failure) {
  const values = new Map(initial === undefined ? [] : [[PURCHASE_DRAFT_KEY, initial]]);
  return {
    values,
    getItem: key => values.get(key) ?? null,
    setItem(key, value) { if (failure) throw Object.assign(new Error('합성 실패'), { name: failure }); values.set(key, value); },
  };
}
const asked = answer => { const messages = []; return { messages, confirm: message => { messages.push(message); return answer; } }; };

test('확인하면 새 번호의 빈 초안을 바로 저장하고 예산과 요청 부서는 남긴다', () => {
  const storage = memory();
  const store = createPurchaseDraftStore(storage);
  store.save(current());
  const dialog = asked(true);
  const result = requestNewDraft(current(), store, dialog.confirm);
  assert.equal(dialog.messages.length, 1);
  assert.match(dialog.messages[0], /저장해 둔 초안/);
  assert.equal(result.saved, true);
  assert.notEqual(result.draft.requestNumber, 'PT-old');
  assert.match(result.notice, /저장했습니다/);
  const reloaded = store.load();
  assert.equal(reloaded.status, 'loaded');
  assert.deepEqual(reloaded.draft, result.draft);
  assert.deepEqual([reloaded.draft.items, reloaded.draft.purpose, reloaded.draft.shippingGroups, reloaded.draft.shippingConfirmations], [[], '', [], []]);
  assert.deepEqual([reloaded.draft.recentBudgets, reloaded.draft.favoriteBudgets, reloaded.draft.requestDepartment], [[A], [B], 'grade-2']);
});

test('취소하면 아무것도 바꾸지 않는다', () => {
  const storage = memory();
  const store = createPurchaseDraftStore(storage);
  store.save(current());
  const before = storage.values.get(PURCHASE_DRAFT_KEY);
  assert.equal(requestNewDraft(current(), store, asked(false).confirm), null);
  assert.equal(storage.values.get(PURCHASE_DRAFT_KEY), before);
});

test('더 새로운 버전의 초안은 덮어쓰지 않고 알린다', () => {
  const newer = JSON.stringify({ version: 99, draft: {} });
  const storage = memory(newer);
  const dialog = asked(true);
  const result = requestNewDraft(current(), createPurchaseDraftStore(storage), dialog.confirm);
  assert.match(dialog.messages[0], /새로운 버전/);
  assert.match(dialog.messages[0], /바꾸지 않습니다/);
  assert.equal(result.saved, false);
  assert.match(result.notice, /덮어쓰지 않았습니다/);
  assert.equal(storage.values.get(PURCHASE_DRAFT_KEY), newer);
  assert.deepEqual(result.draft.items, []);
});

test('손상 초안은 덮어쓴다고 알리고 확인한 뒤에만 덮어쓴다', () => {
  const storage = memory('{깨진 초안');
  const store = createPurchaseDraftStore(storage);
  const no = asked(false);
  assert.equal(requestNewDraft(current(), store, no.confirm), null);
  assert.match(no.messages[0], /읽을 수 없는/);
  assert.match(no.messages[0], /덮어/);
  assert.equal(storage.values.get(PURCHASE_DRAFT_KEY), '{깨진 초안');
  assert.equal(requestNewDraft(current(), store, asked(true).confirm).saved, true);
  assert.equal(store.load().status, 'loaded');
});

test('저장에 실패해도 새 요청은 시작하고 옛 초안이 다시 열릴 수 있음을 글자로 알린다', () => {
  for (const [name, text] of [['QuotaExceededError', /저장 공간이 부족/], ['SecurityError', /저장하지 못했습니다/]]) {
    const result = requestNewDraft(current(), createPurchaseDraftStore(memory(undefined, name)), asked(true).confirm);
    assert.equal(result.saved, false);
    assert.match(result.notice, text);
    assert.match(result.notice, /새로고침/);
  }
});

test('새 요청·분석 교체·입력 비우기는 담기 전 작업이 손실될 때 구체적으로 알린다', () => {
  const store = createPurchaseDraftStore(memory());
  // 원문만 남아 있는 상태에서 새 요청 취소 시 보호
  const rawOnlyDialog = asked(false);
  assert.equal(requestNewDraft(current(), store, rawOnlyDialog.confirm, { raw: '합성 원문', draftCount: 0 }), null);
  assert.match(rawOnlyDialog.messages[0], /입력란에 붙여넣은 원문도 함께 비워집니다/);

  // 담기 전 분석 결과와 원문이 모두 있을 때
  const bothDialog = asked(false);
  assert.equal(requestNewDraft(current(), store, bothDialog.confirm, { raw: '합성 원문', draftCount: 2 }), null);
  assert.match(bothDialog.messages[0], /붙여넣은 원문과 담기 전 분석 결과 2개도 함께 비워집니다/);

  // 분석 교체 확인: 담기 전 결과가 있을 때만 확인 문구 반환
  assert.equal(replaceAnalysisConfirmMessage(0), null);
  assert.match(replaceAnalysisConfirmMessage(3), /담기 전 분석 결과 3개/);

  // 입력 비우기 확인: 원문이 있을 때만 확인 문구 반환
  assert.equal(clearInputConfirmMessage('', 0, false), null);
  assert.equal(clearInputConfirmMessage('   ', 0, false), null);
  assert.match(clearInputConfirmMessage('합성 원문', 0, false), /입력란에 붙여넣은 원문을 비울까요/);
  assert.match(clearInputConfirmMessage('합성 원문', 2, false), /담기 전 분석 결과 2개는 그대로 남고/);
  assert.match(clearInputConfirmMessage('합성 원문', 0, true), /혼합 경고가 발생한 입력란 원문을 비우고/);
});
