import { startNewRequestDraft } from '../../storage/purchase-draft.ts';
import type { createPurchaseDraftStore, PurchaseDraft } from '../../storage/purchase-draft.ts';

type Store = Pick<ReturnType<typeof createPurchaseDraftStore>, 'load' | 'save'>;
export type NewRequestResult = { draft: PurchaseDraft; saved: boolean; notice: string };

const intro = '새 요청을 시작할까요?\n\n담아둔 품목, 구매 목적, 배송비 확인 기록, 붙여넣은 내용과 분석 결과를 모두 비우고 새 요청번호를 만듭니다. 되돌릴 수 없습니다.\n최근·즐겨찾기 예산과 요청 부서는 유지합니다.';

export type PendingWork = { raw?: string; draftCount?: number };

function pendingDetail(pending?: PendingWork): string {
  const hasRaw = (pending?.raw ?? '').trim() !== '';
  const draftCount = pending?.draftCount ?? 0;
  if (hasRaw && draftCount > 0) return `현재 화면의 붙여넣은 원문과 담기 전 분석 결과 ${draftCount}개도 함께 비워집니다.`;
  if (draftCount > 0) return `현재 화면의 담기 전 분석 결과 ${draftCount}개도 함께 비워집니다.`;
  if (hasRaw) return '현재 입력란에 붙여넣은 원문도 함께 비워집니다.';
  return '';
}

/** 분석 교체 시 담기 전 분석 결과가 사라질 때만 확인 문구를 반환한다. */
export function replaceAnalysisConfirmMessage(draftCount: number): string | null {
  if (draftCount <= 0) return null;
  return `담기 전 분석 결과 ${draftCount}개(수정·예산 지정 내용 포함)가 새 분석 결과로 바뀝니다. 계속할까요?`;
}

/** 입력란 비우기 시 붙여넣은 원문이 사라질 때만 확인 문구를 반환한다. */
export function clearInputConfirmMessage(raw: string, draftCount: number, clearMixed: boolean): string | null {
  if (raw.trim() === '') return null;
  if (clearMixed) {
    return '혼합 경고가 발생한 입력란 원문을 비우고 새로 붙여넣을까요? 이미 담아둔 품목은 그대로 유지됩니다.';
  }
  if (draftCount > 0) {
    return `입력란에 붙여넣은 원문을 비울까요? 담기 전 분석 결과 ${draftCount}개는 그대로 남고 입력란 원문만 비워집니다.`;
  }
  return '입력란에 붙여넣은 원문을 비울까요? 이미 담아둔 품목은 그대로 유지됩니다.';
}

/**
 * '새 요청' 버튼. 확인을 받은 뒤 빈 새 초안을 만들어 바로 저장한다(저장하지 않으면 새로고침 때 옛 초안이 열린다).
 * 취소하면 null. 저장에 실패해도 새 요청은 시작하며 notice로 알린다.
 */
export function requestNewDraft(
  current: PurchaseDraft,
  store: Store,
  confirm: (message: string) => boolean,
  pending?: PendingWork,
): NewRequestResult | null {
  // 누르는 시점의 저장 상태를 본다.
  const saved = store.load().status;
  const effect = saved === 'unsupported-version'
    ? '더 새로운 버전의 초안이 있어 저장해 둔 초안은 바꾸지 않습니다.'
    : saved === 'corrupt'
      ? '저장해 둔 초안을 읽을 수 없는 상태입니다. 읽을 수 없는 초안을 빈 새 요청으로 덮어씁니다.'
      : '이 브라우저에 저장해 둔 초안도 빈 새 요청으로 바뀝니다.';
  const extra = pendingDetail(pending);
  if (!confirm([intro, extra, effect].filter(Boolean).join('\n'))) return null;

  const draft = startNewRequestDraft(current);
  const keep = (notice: string) => ({ draft, saved: false, notice });
  const reload = '새로고침하면 이전에 저장한 초안이 다시 열릴 수 있습니다.';
  if (saved === 'unsupported-version') return keep(`새 요청을 시작했습니다. 더 새로운 버전의 초안은 덮어쓰지 않았습니다. ${reload}`);
  const result = store.save(draft);
  if (result.status === 'saved') return { draft, saved: true, notice: '새 요청을 시작하고 빈 초안을 이 브라우저에 저장했습니다.' };
  const cause = result.status === 'storage-error' && result.reason === 'quota' ? '브라우저 저장 공간이 부족해 ' : '';
  return keep(`새 요청을 시작했지만 ${cause}저장하지 못했습니다. ${reload}`);
}
