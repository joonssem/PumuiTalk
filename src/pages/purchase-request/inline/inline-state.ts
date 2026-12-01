import type { PurchaseItem } from '../../../parsers/types.ts';
import { countableItems } from '../../../domain/budget/index.ts';
import { isAmountConfirmed } from '../../../domain/purchase/amount.ts';
import type { ShippingCard } from '../shipping/shipping-cards.ts';

export type PendingCounts = {
  /** 선택한 품목 수. */
  itemCount: number;
  /** 입력 필요: 예산이 비어 있는 선택 품목 id. */
  budgetItemIds: string[];
  /** 확인 전: 상품금액이 없거나 확인하지 않은 선택 품목 id. */
  amountItemIds: string[];
  /** 확인 전: 배송비 카드 key. */
  shippingKeys: string[];
  /** 담당자에게 맡긴 배송비 카드 key. */
  deferredKeys: string[];
  input: number;
  unchecked: number;
  deferred: number;
};

/** 선택한 품목의 남은 입력과 확인을 센다. 맡긴 배송비는 따로 센다. */
export function countPending(items: readonly PurchaseItem[], cards: readonly ShippingCard[]): PendingCounts {
  const selected = countableItems(items).filter(item => item.selected);
  const budgetItemIds = selected.filter(item => item.budgetId === null).map(item => item.id);
  const amountItemIds = selected.filter(item => item.calculatedAmount === null || !isAmountConfirmed(item)).map(item => item.id);
  const keys = (status: ShippingCard['status']) => cards.filter(card => card.status === status).map(card => card.key);
  const shippingKeys = keys('pending');
  const deferredKeys = keys('deferred');
  return {
    itemCount: selected.length, budgetItemIds, amountItemIds, shippingKeys, deferredKeys,
    input: budgetItemIds.length, unchecked: amountItemIds.length + shippingKeys.length, deferred: deferredKeys.length,
  };
}

/**
 * 이 품목과 같은 쇼핑몰·판매업체이면서 배송 그룹이 없고 분할되지 않은 선택 품목.
 * 판매업체를 모르는 품목은 묶지 않고 자기 자신만 돌려준다. 그룹이 있거나 분할된 품목은 빈 목록이다.
 */
export function sameSellerUngrouped(items: readonly PurchaseItem[], target: PurchaseItem): PurchaseItem[] {
  if (target.shippingGroupId !== null || target.parentItemId !== null) return [];
  if (target.seller === null) return [target];
  return countableItems(items).filter(item => item.shippingGroupId === null && item.parentItemId === null
    && item.shop === target.shop && item.seller === target.seller && (item.selected || item.id === target.id));
}

export type StepStatus = 'done' | 'current' | 'todo';
export type StepInfo = { id: 'import' | 'add' | 'check' | 'copy'; label: string; status: StepStatus; detail: string };
export type StepInput = {
  hasAnalysis: boolean; draftCount: number; itemCount: number; selectedCount: number;
  budgetPending: number; amountPending: number; shippingPending: number; shippingDeferred: number; canCopy: boolean;
  /** 구매 목적이 비어 있다. 복사는 막지 않는다. */
  purposeMissing?: boolean;
};

/** 진행 단계(4단계). 처음 끝나지 않은 단계가 현재 단계이고, 복사 단계는 완료로 표시하지 않는다. */
export function buildSteps(input: StepInput): StepInfo[] {
  const none = input.selectedCount === 0;
  const importDone = input.hasAnalysis || input.itemCount > 0;
  const addDone = input.itemCount > 0 && input.draftCount === 0;
  const checkDone = !none && input.budgetPending === 0 && input.amountPending === 0 && input.shippingPending === 0;
  const unchecked = [
    input.amountPending > 0 ? `금액 ${input.amountPending}개` : '',
    input.shippingPending > 0 ? `배송비 ${input.shippingPending}곳` : '',
  ].filter(Boolean).join(' · ');
  const pendingSummary = [
    input.budgetPending > 0 ? `입력 필요: 예산 ${input.budgetPending}개` : '',
    unchecked ? `확인 전: ${unchecked}` : '',
  ].filter(Boolean).join(' · ');
  const checkDetail = none ? '선택한 품목 없음' : pendingSummary
    ? pendingSummary
    : input.shippingDeferred > 0 ? `담당자에게 맡김 ${input.shippingDeferred}곳` : '완료';
  const list: [StepInfo['id'], string, boolean, string][] = [
    ['import', '붙여넣기·분석', importDone, input.draftCount > 0 ? `분석 결과 ${input.draftCount}개` : input.itemCount > 0 ? '완료 · 다른 쇼핑몰도 이어서 추가 가능' : '장바구니를 붙여넣고 분석해 주세요'],
    ['add', '확인하고 담기', addDone, input.draftCount > 0 ? `담기 전 ${input.draftCount}개 · 확인 후 담아 주세요` : input.itemCount > 0 ? `담은 품목 ${input.itemCount}개` : '담은 품목 없음'],
    ['check', '예산·금액·배송비 확인', checkDone, checkDetail],
    ['copy', '메시지 복사', false, input.canCopy ? `${input.purposeMissing ? '구매 목적 비어 있음 · ' : ''}맨 아래에서 복사해 품의 담당자에게 직접 보내 주세요` : '품목을 담고 선택하면 메시지가 만들어집니다'],
  ];
  let currentSet = false;
  return list.map(([id, label, done, detail]) => {
    let status: StepStatus = 'todo';
    if (done) status = 'done';
    else if (!currentSet) { status = 'current'; currentSet = true; }
    return { id, label, status, detail };
  });
}
