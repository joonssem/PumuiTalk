// 메시지는 담는 사람이 직접 보낸다. 담당자 이름이나 계정은 받지 않는다.
export const SEND_GUIDE = '복사한 메시지를 쿨메신저에서 품의 담당자에게 붙여넣어 보내 주세요.';

/** 복사를 시도한 결과와 그때의 메시지. 메시지가 바뀌면 결과를 버린다. */
export type CopyState = { ok: boolean; text: string } | null;

export const copyNotice = (ok: boolean): string =>
  `${ok ? '품의 메시지를 복사했습니다.' : '미리보기에서 메시지를 직접 선택해 복사해 주세요.'} ${SEND_GUIDE}`;
