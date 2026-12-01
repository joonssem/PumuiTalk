import assert from 'node:assert/strict';
import test from 'node:test';
import { createApprovalProgressStore, markApprovalItem, approvalItemProgressKey } from '../../src/storage/approval-progress.ts';

test('처리 체크는 저장 후 복구되고 내보내기 선택과 다른 요청 버전에 영향을 주지 않는다', () => {
  const memory = new Map();
  const store = createApprovalProgressStore(() => ({ getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) }));
  const key = approvalItemProgressKey('version-a', 'abc', 1);
  const differentVersion = approvalItemProgressKey('version-b', 'abc', 1);
  const editedMessage = approvalItemProgressKey('version-a', 'def', 1);
  const before = new Set();
  const completed = markApprovalItem(before, key, true);
  assert.equal(before.size, 0);
  assert.equal(store.save(completed), true);
  const restored = store.load();
  assert.deepEqual(restored, { keys: new Set([key]), ok: true });
  assert.equal(restored.keys.has(differentVersion) || restored.keys.has(editedMessage), false);
  assert.equal(store.save(markApprovalItem(restored.keys, key, false)), true);
  assert.deepEqual(store.load().keys, new Set());
});

test('손상된 처리 이력이나 저장소 오류를 상태로 구분한다', () => {
  const corrupt = createApprovalProgressStore(() => ({ getItem: () => '{', setItem() {} }));
  assert.deepEqual(corrupt.load(), { ok: false, keys: new Set() });
  const denied = createApprovalProgressStore(() => { throw new Error('denied'); });
  assert.deepEqual(denied.load(), { ok: false, keys: new Set() });
  assert.equal(denied.save(new Set()), false);
});

test('clear는 품의 관리 처리 이력만 비우고 다른 키(구매 요청 초안 등)는 유지한다', () => {
  const memory = new Map([['pumuitalk.purchase-request.draft', '{"keep":true}']]);
  const store = createApprovalProgressStore(() => ({
    getItem: key => memory.get(key) ?? null,
    setItem: (key, value) => memory.set(key, value),
    removeItem: key => memory.delete(key),
  }));
  const key = approvalItemProgressKey('v1', 'abc', 1);
  assert.equal(store.save(new Set([key])), true);
  assert.equal(store.clear(), true);
  assert.deepEqual(store.load(), { ok: true, keys: new Set() });
  assert.equal(memory.get('pumuitalk.purchase-request.draft'), '{"keep":true}');
});
