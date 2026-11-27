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
