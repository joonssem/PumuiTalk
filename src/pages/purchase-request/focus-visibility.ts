type Rect = Pick<DOMRect, 'top' | 'bottom' | 'left' | 'right'>;
type Obstruction = Rect & { edge: 'top' | 'bottom' };

/** 실제로 고정된 막대와 같은 열에 있는 초점을 화면의 보이는 구간으로 이동한다. */
export function focusScrollDelta(target: Rect, bars: readonly Obstruction[], viewportHeight: number): number {
  let top = 8, bottom = viewportHeight - 8;
  for (const bar of bars) {
    if (target.right <= bar.left || target.left >= bar.right || bar.bottom <= 0 || bar.top >= viewportHeight) continue;
    if (bar.edge === 'top') top = Math.max(top, bar.bottom + 8);
    else bottom = Math.min(bottom, bar.top - 8);
  }
  if (target.top < top || target.bottom - target.top > bottom - top) return target.top - top;
  return target.bottom > bottom ? target.bottom - bottom : 0;
}

/** 지금 화면에 붙어 있는 막대를 실측해 대상이 가리면 그만큼 스크롤한다. */
export function revealBelowBars(root: HTMLElement, target: Element): void {
  const win = root.ownerDocument.defaultView;
  if (!win) return;
  const bars: Obstruction[] = [];
  for (const element of root.querySelectorAll<HTMLElement>('.step-rail, .budget-bulk-bar, .next-check')) {
    if (element.contains(target)) continue;
    const style = win.getComputedStyle(element);
    if (style.position !== 'sticky' && style.position !== 'fixed') continue;
    const rect = element.getBoundingClientRect();
    const top = Number.parseFloat(style.top), bottom = Number.parseFloat(style.bottom);
    if (Number.isFinite(top) && rect.top <= top + 1) bars.push({ ...rect.toJSON(), edge: 'top' });
    else if (Number.isFinite(bottom) && rect.bottom >= win.innerHeight - bottom - 1) bars.push({ ...rect.toJSON(), edge: 'bottom' });
  }
  const delta = focusScrollDelta(target.getBoundingClientRect(), bars, win.innerHeight);
  if (Math.abs(delta) > 1) win.scrollBy({ top: delta, behavior: 'instant' });
}

/**
 * 키보드로 옮긴 초점이 막대에 가리지 않게 한다.
 * 마우스·터치의 초점에는 움직이지 않는다. 누르는 도중 화면이 밀리면 누른 곳이 달라진다.
 */
export function watchFocusVisibility(root: HTMLElement): () => void {
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  if (!win) return () => {};
  let frame = 0;
  let byPointer = false;
  const pointer = () => { byPointer = true; };
  const keyboard = () => { byPointer = false; };
  const reveal = () => {
    if (byPointer) return;
    win.cancelAnimationFrame(frame);
    // 브라우저 기본 초점 스크롤과 React의 펼침이 반영된 뒤 실측한다.
    frame = win.requestAnimationFrame(() => {
      const target = doc.activeElement;
      if (target instanceof win.HTMLElement && root.contains(target)) revealBelowBars(root, target);
    });
  };
  // 초점이 body에 있을 때의 키 입력도 받도록 문서에서 듣는다.
  doc.addEventListener('pointerdown', pointer, true);
  doc.addEventListener('keydown', keyboard, true);
  root.addEventListener('focusin', reveal);
  return () => {
    doc.removeEventListener('pointerdown', pointer, true);
    doc.removeEventListener('keydown', keyboard, true);
    root.removeEventListener('focusin', reveal);
    win.cancelAnimationFrame(frame);
  };
}
