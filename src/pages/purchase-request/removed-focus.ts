/**
 * 키보드로 누른 컨트롤이 React 변경으로 사라졌을 때만 다음 대상으로 초점을 돌린다.
 * 포인터 조작은 null을 전달한다. 실패로 컨트롤이 남거나 사용자가 초점을 옮겼다면 간섭하지 않는다.
 */
export function restoreRemovedFocus(origin: HTMLElement | null, candidates: () => readonly (HTMLElement | null)[]): void {
  if (!origin) return;
  const doc = origin.ownerDocument;
  if (doc.activeElement !== origin) return;
  doc.defaultView?.requestAnimationFrame(() => {
    if (origin.isConnected || (doc.activeElement !== doc.body && doc.activeElement !== origin)) return;
    const target = candidates().find(element => element?.isConnected);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'nearest' });
  });
}
