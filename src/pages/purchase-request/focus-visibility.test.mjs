// 합성 화면 좌표. 브라우저 실측 회귀는 PT_design의 동일 재현 절차로 확인한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { focusScrollDelta, revealBelowBars, watchFocusVisibility } from './focus-visibility.ts';

/** 합성 화면: 높이 700, 위에 붙은 막대(0~60) 하나, 초점 대상은 막대 뒤(20~50). */
function fakeScreen() {
  const listeners = new Map();
  const scrolled = [];
  const rect = (top, bottom) => ({ top, bottom, left: 0, right: 300, toJSON() { return { top, bottom, left: 0, right: 300 }; } });
  class FakeElement {
    constructor(box) { this.box = box; }
    getBoundingClientRect() { return this.box; }
    contains(other) { return other === this; }
  }
  const target = new FakeElement(rect(20, 50));
  const bar = new FakeElement(rect(0, 60));
  const win = {
    HTMLElement: FakeElement, innerHeight: 700,
    requestAnimationFrame: run => { run(); return 1; }, cancelAnimationFrame() {},
    getComputedStyle: () => ({ position: 'sticky', top: '0px', bottom: 'auto' }),
    scrollBy: options => scrolled.push(options.top),
  };
  const events = {
    addEventListener: (type, listener) => listeners.set(type, [...(listeners.get(type) ?? []), listener]),
    removeEventListener: (type, listener) => listeners.set(type, (listeners.get(type) ?? []).filter(entry => entry !== listener)),
  };
  const doc = { ...events, defaultView: win, activeElement: target };
  const root = { ...events, ownerDocument: doc, contains: () => true, querySelectorAll: () => [bar] };
  const emit = type => { for (const listener of listeners.get(type) ?? []) listener({}); };
  const count = () => [...listeners.values()].reduce((sum, list) => sum + list.length, 0);
  return { root, target, scrolled, emit, count };
}

test('마우스나 터치로 생긴 초점은 화면을 움직이지 않는다', () => {
  const screen = fakeScreen();
  const stop = watchFocusVisibility(screen.root);
  screen.emit('pointerdown');
  screen.emit('focusin');
  assert.deepEqual(screen.scrolled, []);
  stop();
});

test('마우스를 쓴 뒤에도 키보드로 옮긴 초점은 막대 아래로 보이게 한다', () => {
  const screen = fakeScreen();
  const stop = watchFocusVisibility(screen.root);
  screen.emit('pointerdown');
  screen.emit('keydown');
  screen.emit('focusin');
  assert.deepEqual(screen.scrolled, [-48]);
  stop();
  assert.equal(screen.count(), 0);
});

test('표의 고치기처럼 직접 호출하면 입력 방식과 관계없이 막대 아래로 옮긴다', () => {
  const screen = fakeScreen();
  revealBelowBars(screen.root, screen.target);
  assert.deepEqual(screen.scrolled, [-48]);
});

test('윗 고정 막대 뒤의 초점은 아래로 보이게 올려 스크롤한다', () => {
  assert.equal(focusScrollDelta({ top: 20, bottom: 60, left: 100, right: 200 },
    [{ top: 8, bottom: 120, left: 0, right: 400, edge: 'top' }], 700), -108);
});
test('다른 열의 막대나 이미 보이는 초점 때문에 화면을 움직이지 않는다', () => {
  assert.equal(focusScrollDelta({ top: 40, bottom: 80, left: 300, right: 400 },
    [{ top: 8, bottom: 200, left: 0, right: 200, edge: 'top' }], 700), 0);
  assert.equal(focusScrollDelta({ top: 200, bottom: 240, left: 100, right: 200 },
    [{ top: 8, bottom: 120, left: 0, right: 400, edge: 'top' }], 700), 0);
});
test('아랫 고정 막대와 화면보다 큰 대상은 초점을 볼 수 있는 방향으로 이동한다', () => {
  assert.equal(focusScrollDelta({ top: 630, bottom: 674, left: 100, right: 200 },
    [{ top: 620, bottom: 692, left: 0, right: 400, edge: 'bottom' }], 700), 62);
  assert.equal(focusScrollDelta({ top: -700, bottom: 800, left: 100, right: 200 },
    [{ top: 8, bottom: 60, left: 0, right: 400, edge: 'top' }], 700), -768);
});
