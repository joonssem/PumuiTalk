// 합성 DOM 대역으로 React 변경 전/후 초점 상태를 재현한다. 실제 브라우저도 별도로 확인한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { restoreRemovedFocus } from './removed-focus.ts';

function fixture() {
  const frames = [];
  const doc = { body: {}, defaultView: { requestAnimationFrame: run => frames.push(run) } };
  const source = { ownerDocument: doc, isConnected: true };
  doc.activeElement = source;
  const focused = [];
  const target = { isConnected: true, focus: () => { doc.activeElement = target; focused.push('target'); }, scrollIntoView: () => {} };
  return { doc, source, target, focused, flush: () => frames.splice(0).forEach(run => run()) };
}

test('키보드 조작으로 버튼이 제거되면 변경 후의 인접 대상에 초점을 돌린다', () => {
  const f = fixture();
  restoreRemovedFocus(f.source, () => [f.target]);
  f.source.isConnected = false;
  f.doc.activeElement = f.doc.body;
  f.flush();
  assert.deepEqual(f.focused, ['target']);
});

test('검증 실패로 버튼이 남았거나 사용자가 다른 곳으로 이동했으면 초점을 뺏지 않는다', () => {
  for (const moved of [false, true]) {
    const f = fixture();
    restoreRemovedFocus(f.source, () => [f.target]);
    if (moved) { f.source.isConnected = false; f.doc.activeElement = {}; }
    f.flush();
    assert.deepEqual(f.focused, []);
  }
});

test('포인터 조작·활성 대상 불일치·사라진 후보에는 초점을 강제하지 않는다', () => {
  const f = fixture();
  restoreRemovedFocus(null, () => [f.target]);
  f.doc.activeElement = {};
  restoreRemovedFocus(f.source, () => [f.target]);
  f.doc.activeElement = f.source;
  f.target.isConnected = false;
  restoreRemovedFocus(f.source, () => [f.target, null]);
  f.source.isConnected = false; f.doc.activeElement = f.doc.body;
  f.flush();
  assert.deepEqual(f.focused, []);
});

test('새로 생성된 분할 행을 변경 후 찾고 없으면 남아 있는 제목을 사용한다', () => {
  const f = fixture();
  let generated = null;
  restoreRemovedFocus(f.source, () => [generated, f.target]);
  f.source.isConnected = false; f.doc.activeElement = f.doc.body;
  generated = { isConnected: false };
  f.flush();
  assert.deepEqual(f.focused, ['target']);
});
