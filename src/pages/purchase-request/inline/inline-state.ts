import type { PurchaseItem, ShippingGroup } from '../../../parsers/types.ts';
import { countableItems } from '../../../domain/budget/index.ts';
import { isManualShippingGroup } from '../../../domain/shipping/index.ts';
import type { CartShippingPendingReason, CartShippingResult, ShippingReview } from '../../../domain/shipping/index.ts';
import { shopNames } from '../model.ts';

export type PendingInputs = {
  /** 예산이 비어 있는 선택 품목 id. */
  budgetItemIds: string[];
  /** 사용자가 배송비를 입력·확인해야 하는 배송 그룹 id, 그룹이 없는 품목은 품목 id. */
  shippingKeys: string[];
  total: number;
};

/** 선택한 품목 중 사용자가 아직 입력해야 하는 예산과 배송비를 센다. 배송비는 deriveCartShipping의 pending만 센다. */
export function pendingInputs(items: readonly PurchaseItem[], shippingPending: CartShippingResult['pending']): PendingInputs {
  const selected = countableItems(items).filter(item => item.selected);
  const budgetItemIds = selected.filter(item => item.budgetId === null).map(item => item.id);
  const shippingKeys = [...new Set(shippingPending.flatMap(entry => entry.groupId !== null ? [entry.groupId] : entry.itemIds))];
  return { budgetItemIds, shippingKeys, total: budgetItemIds.length + shippingKeys.length };
}

export type ShippingState = {
  /** 장바구니 표시값으로 자동 확인된 그룹. */
  autoGroups: ReadonlySet<string>;
  /** 장바구니가 무료배송으로 표시해 자동으로 0원 확인된 그룹 없는 품목. */
  autoFreeItems: ReadonlySet<string>;
  /** 사용자가 직접 확정한 기록이 있는 그룹. */
  userGroups: ReadonlySet<string>;
  /** 입력이 필요한 그룹과 사유. */
  pendingByGroup: ReadonlyMap<string, CartShippingPendingReason>;
  /** 입력이 필요한 그룹 없는 품목. */
  pendingItems: ReadonlySet<string>;
};

export function shippingStateOf(derived: Pick<CartShippingResult, 'autoGroupIds' | 'autoFreeItemIds' | 'userConfirmations' | 'pending'>): ShippingState {
  return {
    autoGroups: new Set(derived.autoGroupIds),
    autoFreeItems: new Set(derived.autoFreeItemIds),
    userGroups: new Set(derived.userConfirmations.map(entry => entry.groupId)),
    pendingByGroup: new Map(derived.pending.filter(entry => entry.groupId !== null).map(entry => [entry.groupId as string, entry.reason])),
    pendingItems: new Set(derived.pending.filter(entry => entry.groupId === null).flatMap(entry => entry.itemIds)),
  };
}

/** 무료 조건이 있고 표시 배송비가 없는 그룹은 조건 미충족이므로 사유를 함께 알린다. */
export function noFeeReasonText(group: Pick<ShippingGroup, 'displayedFee' | 'freeShippingThreshold'>): string {
  if (group.freeShippingThreshold !== null && group.displayedFee === null) {
    return `무료 조건(${group.freeShippingThreshold.toLocaleString('ko-KR')}원 이상) 미충족 · 배송비 입력 필요`;
  }
  return pendingReasonText['no-fee'];
}

export const pendingReasonText: Record<CartShippingPendingReason, string> = {
  'no-fee': '배송비 표시 없음 · 입력 필요',
  'amount-unknown': '무료 조건 판단 불가 · 금액 확인 필요',
  'partial-group': '묶음 일부만 담음 · 배송비 확인 필요',
  'needs-budget': '부담 예산 선택 필요',
  'user-recheck': '다시 확인 필요',
  'no-shipping-info': '배송 정보 없음 · 입력 필요',
};

/** 배송 그룹의 대기 사유 문구. */
export function pendingText(group: Pick<ShippingGroup, 'displayedFee' | 'freeShippingThreshold'>, reason: CartShippingPendingReason): string {
  return reason === 'no-fee' ? noFeeReasonText(group) : pendingReasonText[reason];
}

/** 대기 중인 배송 그룹별 사유 문구. 상세 정리의 배송비 카드에 쓴다. */
export function shippingReasonTexts(groups: readonly ShippingGroup[], state: ShippingState): Map<string, string> {
  return new Map(groups.flatMap(group => {
    const reason = state.pendingByGroup.get(group.id);
    return reason ? [[group.id, pendingText(group, reason)] as const] : [];
  }));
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

export type SummaryStatus = 'auto' | 'confirmed' | 'needs-input' | 'needs-budget' | 'stale';
export type SummaryRow = {
  /** 배송 그룹 id, 그룹이 없는 품목은 품목 id. 카드 안 배송 컨트롤의 data-shipping-key와 같다. */
  key: string;
  seller: string | null;
  shopName: string;
  itemCount: number;
  display: string;
  status: SummaryStatus;
  statusText: string;
};

const wonText = (value: number) => `${value.toLocaleString('ko-KR')}원`;

/** 선택한 품목의 배송비를 그룹·품목 단위로 한눈에 보도록 정리한다. 자동 입력·사용자 확정·입력 필요를 문구로 구분한다. */
export function buildShippingSummary(items: readonly PurchaseItem[], groups: readonly ShippingGroup[], review: ShippingReview, state: ShippingState): SummaryRow[] {
  const groupById = new Map(groups.map(group => [group.id, group]));
  const reviewById = new Map(review.groups.map(entry => [entry.groupId, entry]));
  const rows: SummaryRow[] = [];
  const seen = new Set<string>();
  for (const item of countableItems(items).filter(entry => entry.selected)) {
    if (item.shippingGroupId === null) {
      if (state.autoFreeItems.has(item.id)) {
        rows.push({ key: item.id, seller: item.seller, shopName: shopNames[item.shop], itemCount: 1, display: '장바구니 무료배송 표시', status: 'auto', statusText: '자동 입력 0원 (무료)' });
      } else {
        rows.push({ key: item.id, seller: item.seller, shopName: shopNames[item.shop], itemCount: 1, display: '배송 정보 없음', status: 'needs-input', statusText: '입력 필요' });
      }
      continue;
    }
    const group = groupById.get(item.shippingGroupId);
    const entry = reviewById.get(item.shippingGroupId);
    if (!group || !entry || seen.has(group.id)) continue;
    seen.add(group.id);
    const manual = isManualShippingGroup(group);
    const shown = group.displayedFee === null ? '장바구니 표시 없음' : group.displayedFee === 0 ? '장바구니 무료배송 표시' : `장바구니 표시 ${wonText(group.displayedFee)}`;
    const threshold = group.freeShippingThreshold === null ? '' : ` · ${wonText(group.freeShippingThreshold)} 이상 무료 조건`;
    let status: SummaryStatus = 'needs-input';
    let statusText = '입력 필요';
    const reason = state.pendingByGroup.get(group.id);
    if (reason === 'needs-budget') { status = 'needs-budget'; statusText = '부담 예산 선택 필요'; }
    else if (reason === 'user-recheck') { status = 'stale'; statusText = '다시 확인 필요'; }
    else if (reason === 'amount-unknown') { statusText = '금액 확인 필요'; }
    else if (reason === 'partial-group') { statusText = '일부만 담음 · 확인 필요'; }
    else if (reason === 'no-fee' && group.freeShippingThreshold !== null && group.displayedFee === null) { statusText = '무료 조건 미충족 · 입력 필요'; }
    else if (entry.status === 'confirmed' && state.autoGroups.has(group.id) && !state.userGroups.has(group.id)) {
      status = 'auto'; statusText = entry.confirmedFee === 0 ? '자동 입력 0원 (무료)' : `자동 입력 ${wonText(entry.confirmedFee ?? 0)}`;
    } else if (entry.status === 'confirmed') { status = 'confirmed'; statusText = `확정 ${wonText(entry.confirmedFee ?? 0)}`; }
    rows.push({
      key: group.id, seller: group.seller, shopName: shopNames[group.shop], itemCount: entry.selectedItemIds.length,
      display: `${manual ? '직접 입력 · ' : ''}${shown}${threshold}`, status, statusText,
    });
  }
  return rows;
}

export type StepStatus = 'done' | 'current' | 'todo';
export type StepInfo = { id: 'import' | 'add' | 'budget' | 'shipping' | 'copy'; label: string; status: StepStatus; detail: string };
export type StepInput = {
  hasAnalysis: boolean; draftCount: number; itemCount: number; selectedCount: number;
  budgetPending: number; shippingPending: number; canCopy: boolean;
};

/** 진행 단계. 처음 끝나지 않은 단계가 현재 단계이고, 복사 단계는 완료로 표시하지 않는다. */
export function buildSteps(input: StepInput): StepInfo[] {
  const importDone = input.hasAnalysis || input.itemCount > 0;
  const addDone = input.itemCount > 0 && input.draftCount === 0;
  const budgetDone = input.selectedCount > 0 && input.budgetPending === 0;
  const shippingDone = input.selectedCount > 0 && input.shippingPending === 0;
  const list: [StepInfo['id'], string, boolean, string][] = [
    ['import', '붙여넣기·분석', importDone, input.draftCount > 0 ? `분석 결과 ${input.draftCount}개` : input.itemCount > 0 ? '완료' : '장바구니를 붙여넣어 주세요'],
    ['add', '담기', addDone, input.draftCount > 0 ? `담기 전 ${input.draftCount}개` : input.itemCount > 0 ? `담은 품목 ${input.itemCount}개` : '담은 품목 없음'],
    ['budget', '예산', budgetDone, input.selectedCount === 0 ? '선택한 품목 없음' : input.budgetPending > 0 ? `예산 미지정 ${input.budgetPending}개` : '완료'],
    ['shipping', '배송비 확인', shippingDone, input.selectedCount === 0 ? '선택한 품목 없음' : input.shippingPending > 0 ? `확인 필요 ${input.shippingPending}곳` : '완료'],
    ['copy', '메시지 복사', false, input.canCopy ? '맨 아래에서 완성된 메시지를 복사합니다' : '품목을 담고 선택하면 메시지가 만들어집니다'],
  ];
  let currentSet = false;
  return list.map(([id, label, done, detail]) => {
    let status: StepStatus = 'todo';
    if (done) status = 'done';
    else if (!currentSet) { status = 'current'; currentSet = true; }
    return { id, label, status, detail };
  });
}
