import type { PurchaseDraft } from '../../storage/purchase-draft.ts';

/** 초안에 저장되는 내용을 비교하기 위한 문자열. 속성 순서를 고정한다. */
export function draftFingerprint(draft: PurchaseDraft): string {
  return JSON.stringify([
    draft.items, draft.purpose, draft.recentBudgets, draft.favoriteBudgets, draft.requestNumber, draft.requestDepartment ?? null,
    draft.shippingGroups ?? [], draft.shippingConfirmations ?? [], draft.shippingDeferrals ?? [], draft.priceBasis ?? null,
  ]);
}

/** 잃을 내용(품목·구매 목적·요청 부서)이 있고 마지막 저장과 다를 때만 true. */
export function hasUnsavedChanges(draft: PurchaseDraft, savedFingerprint: string | null): boolean {
  const hasContent = draft.items.length > 0 || draft.purpose.trim() !== '' || (draft.requestDepartment ?? null) !== null;
  return hasContent && draftFingerprint(draft) !== savedFingerprint;
}

export type PendingImportWork = { raw: string; draftCount: number };

/** 담기 전 입력 원문이나 분석 결과가 남아 있는지 확인한다. 초안 저장 대상과 별도로 판단한다. */
export function hasPendingImportWork(raw: string, draftCount: number): boolean {
  return raw.trim() !== '' || draftCount > 0;
}

/** 저장하지 않은 초안 변경 또는 담기 전 작업이 남아 있으면 이탈 경고 대상으로 본다. */
export function shouldWarnBeforeLeave(
  draft: PurchaseDraft,
  savedFingerprint: string | null,
  pending: PendingImportWork,
): boolean {
  return hasUnsavedChanges(draft, savedFingerprint) || hasPendingImportWork(pending.raw, pending.draftCount);
}

/** 초안 저장 결과에 담기 전 작업 미저장 안내를 덧붙인다. 원문과 분석 결과는 저장하거나 버리지 않는다. */
export function appendPendingSaveHint(baseNotice: string, pending: PendingImportWork): string {
  if (pending.draftCount > 0) {
    return `${baseNotice} 담기 전 분석 결과 ${pending.draftCount}개는 초안에 저장되지 않습니다. 함께 저장하려면 먼저 목록에 담아 주세요.`;
  }
  if (pending.raw.trim() !== '') {
    return `${baseNotice} 붙여넣은 원문은 초안에 저장되지 않습니다. 함께 저장하려면 ‘① 담기’에서 먼저 목록에 담아 주세요.`;
  }
  return baseNotice;
}

type LeaveEvent = { preventDefault(): void; returnValue?: unknown };
type LeaveTarget = {
  addEventListener(type: 'beforeunload', listener: (event: LeaveEvent) => void): void;
  removeEventListener(type: 'beforeunload', listener: (event: LeaveEvent) => void): void;
};

/** dirty일 때만 새로고침·탭 닫기 전에 브라우저 확인창을 띄운다. 해제 함수를 돌려준다. */
export function watchLeave(target: LeaveTarget, dirty: boolean): (() => void) | undefined {
  if (!dirty) return undefined;
  const warn = (event: LeaveEvent) => { event.preventDefault(); event.returnValue = ''; };
  target.addEventListener('beforeunload', warn);
  return () => target.removeEventListener('beforeunload', warn);
}
