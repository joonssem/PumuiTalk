import type { ClipboardInspection } from '../../../clipboard/inspect.ts';

export type ClipboardCheckState = {
  result: ClipboardInspection | null;
  count: number;
  /** 직전 onPaste에 의한 후속 onChange 1회만 결과를 유지하기 위한 표시. */
  awaitingPasteChange: boolean;
};

export const EMPTY_CLIPBOARD_CHECK: ClipboardCheckState = {
  result: null,
  count: 0,
  awaitingPasteChange: false,
};

/** 장바구니 입력칸에 붙여넣었을 때: 기본 붙여넣기는 막지 않고 마지막 붙여넣기 진단 결과만 갱신한다. */
export function recordPasteInspection(previous: ClipboardCheckState, result: ClipboardInspection): ClipboardCheckState {
  // 일반 글자가 없는 붙여넣기(이미지 등)는 후속 onChange가 발생하지 않으므로 대기 표시를 남기지 않는다.
  const awaitingPasteChange = result.status !== 'inspected' || result.hasPlainText;
  return { result, count: previous.count + 1, awaitingPasteChange };
}

/** 입력칸 내용이 바뀌었을 때: 직전 붙여넣기로 생긴 첫 변경만 유지하고, 직접 편집이나 빈 값이면 오래된 결과를 지운다. */
export function handleCartTextChange(previous: ClipboardCheckState, nextText: string): ClipboardCheckState {
  if (nextText === '') return EMPTY_CLIPBOARD_CHECK;
  if (previous.awaitingPasteChange) return { ...previous, awaitingPasteChange: false };
  if (previous.result === null) return previous;
  return EMPTY_CLIPBOARD_CHECK;
}

/** 키 입력·잘라내기처럼 붙여넣기 외 편집이 시작되면 보류 중이던 붙여넣기 표시를 해제한다. */
export function clearAwaitingPaste(previous: ClipboardCheckState): ClipboardCheckState {
  return previous.awaitingPasteChange ? { ...previous, awaitingPasteChange: false } : previous;
}
