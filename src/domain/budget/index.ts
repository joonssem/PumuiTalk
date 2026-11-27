import type { PurchaseItem } from '../../parsers/types.ts';
import { hasCouponPrice } from '../purchase/price-basis.ts';

export type BudgetRef = { id: string; name: string };

export type BudgetFailureCode =
  | 'empty-selection' | 'invalid-budget' | 'item-not-found' | 'duplicate-item'
  | 'already-split' | 'split-row' | 'invalid-allocation' | 'quantity-unknown'
  | 'quantity-mismatch' | 'amount-unconfirmed' | 'amount-mismatch' | 'id-collision';

export type BudgetFailure = {
  ok: false;
  code: BudgetFailureCode;
  message: string;
  itemIds?: string[];
  /** 사용자가 금액을 확인·입력해야 계속할 수 있는 경우. */
  needsConfirmation?: true;
};

export type BudgetAllocation = {
  budget: BudgetRef;
  quantity: number;
  /** 단가 근거가 없을 때 사용자가 확인한 이 분할 행의 상품금액(원). */
  confirmedAmount?: number;
};

export type AssignBudgetResult = { ok: true; items: PurchaseItem[] } | BudgetFailure;
export type SplitBudgetResult =
  | {
    ok: true;
    /** 원본 행은 그대로 두고 분할 행을 뒤에 덧붙인 새 목록. */
    items: PurchaseItem[];
    splitItems: PurchaseItem[];
    /** 배송비 부담 예산을 사용자가 정해야 하는 배송 그룹. 자동으로 확정하지 않는다. */
    shippingBudgetDecisionGroupIds: string[];
  }
  | BudgetFailure;
export type ClearSplitResult = { ok: true; items: PurchaseItem[] } | BudgetFailure;

function fail(code: BudgetFailureCode, message: string, extra: Partial<BudgetFailure> = {}): BudgetFailure {
  return { ok: false, code, message, ...extra };
}

const isWon = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const isPositiveInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

function validBudget(budget: BudgetRef | null | undefined): budget is BudgetRef {
  return !!budget && typeof budget.id === 'string' && budget.id.trim() !== ''
    && typeof budget.name === 'string' && budget.name.trim() !== '';
}

function hasChildren(items: readonly PurchaseItem[], id: string): boolean {
  return items.some((item) => item.parentItemId === id);
}

/** 선택 품목에 예산을 일괄 지정한다. 하나라도 실패하면 아무것도 바꾸지 않는다. */
export function assignBudget(
  items: readonly PurchaseItem[],
  itemIds: readonly string[],
  budget: BudgetRef,
): AssignBudgetResult {
  if (!validBudget(budget)) return fail('invalid-budget', '예산 ID와 이름이 필요합니다.');
  if (itemIds.length === 0) return fail('empty-selection', '예산을 지정할 품목을 선택해 주세요.');
  const unique = new Set(itemIds);
  if (unique.size !== itemIds.length) {
    return fail('duplicate-item', '같은 품목이 여러 번 선택되었습니다.', { itemIds: [...itemIds] });
  }
  const byId = new Map(items.map((item) => [item.id, item]));
  const missing = itemIds.filter((id) => !byId.has(id));
  if (missing.length > 0) return fail('item-not-found', '목록에 없는 품목이 있습니다.', { itemIds: missing });
  // 분할된 원본은 분할 행이 예산을 가지므로 직접 지정할 수 없다.
  const split = itemIds.filter((id) => hasChildren(items, id));
  if (split.length > 0) {
    return fail('already-split', '예산별로 분할된 원본에는 예산을 지정할 수 없습니다.', { itemIds: split });
  }
  return {
    ok: true,
    items: items.map((item) => unique.has(item.id)
      ? { ...item, budgetId: budget.id, budgetName: budget.name } : item),
  };
}

function defaultCreateId(parentId: string, index: number): string {
  return `${parentId}#budget-${index + 1}`;
}

// 예상단가 기준을 쿠폰 적용 전으로 둔 품목은 상품금액이 적용 전 표시 금액이다.
function usesBeforeCouponAmount(item: PurchaseItem): boolean {
  return hasCouponPrice(item) && item.calculatedAmount === item.displayedOriginalAmount;
}

// 단가와 총액이 서로 맞는지. 사용자가 수량·단가를 고친 행(priceSource 'user')의 장바구니 표시 금액은 옛 값이라 비교하지 않는다.
function unitIsReliable(item: PurchaseItem): boolean {
  const unit = item.discountedUnitPrice;
  return unit !== null && isWon(unit) && item.quantity !== null
    && item.calculatedAmount === unit * item.quantity
    && (item.priceSource === 'user' || item.displayedPayableAmount === null
      || item.displayedPayableAmount === item.calculatedAmount || usesBeforeCouponAmount(item))
    && item.priceSource !== 'unknown';
}

/** 분할 전후에 보존해야 하는 원본 상품금액. 사용자가 고친 행은 계산 금액만 쓴다. null이면 먼저 단가를 입력해야 한다. */
export function splitSourceAmount(item: PurchaseItem): number | null {
  if (item.priceSource === 'user' || unitIsReliable(item) || usesBeforeCouponAmount(item)) return item.calculatedAmount;
  return item.displayedPayableAmount ?? item.calculatedAmount;
}

/**
 * 한 품목의 수량을 여러 예산으로 나눈다. 수량 합과 상품금액 합은 원본과 같아야 한다.
 * 금액은 확정된 단가 × 수량으로만 배분하고, 근거가 없으면 반올림하지 않고 확인을 요청한다.
 */
export function splitItemByBudget(
  items: readonly PurchaseItem[],
  itemId: string,
  allocations: readonly BudgetAllocation[],
  options: { createId?: (parentId: string, index: number) => string } = {},
): SplitBudgetResult {
  const parent = items.find((item) => item.id === itemId);
  if (!parent) return fail('item-not-found', '분할할 품목을 찾을 수 없습니다.', { itemIds: [itemId] });
  if (parent.parentItemId !== null) {
    return fail('split-row', '분할 행은 다시 나눌 수 없습니다. 분할을 해제한 뒤 원본을 나눠 주세요.', { itemIds: [itemId] });
  }
  if (hasChildren(items, itemId)) {
    return fail('already-split', '이미 분할된 품목입니다. 분할을 해제한 뒤 다시 나눠 주세요.', { itemIds: [itemId] });
  }
  if (parent.quantity === null || !isPositiveInteger(parent.quantity)) {
    return fail('quantity-unknown', '원본 수량을 알 수 없어 분할할 수 없습니다.', { itemIds: [itemId] });
  }
  if (allocations.length < 2) {
    return fail('invalid-allocation', '분할에는 서로 다른 예산 두 개 이상이 필요합니다.');
  }
  const budgetIds = new Set<string>();
  for (const allocation of allocations) {
    if (!validBudget(allocation.budget)) return fail('invalid-budget', '예산 ID와 이름이 필요합니다.');
    if (!isPositiveInteger(allocation.quantity)) {
      return fail('invalid-allocation', '분할 수량은 1 이상의 정수여야 합니다.');
    }
    if (allocation.confirmedAmount !== undefined && !isWon(allocation.confirmedAmount)) {
      return fail('invalid-allocation', '확인한 금액은 0 이상의 정수여야 합니다.');
    }
    if (budgetIds.has(allocation.budget.id)) {
      return fail('invalid-allocation', '같은 예산이 여러 번 지정되었습니다. 수량을 합쳐 주세요.');
    }
    budgetIds.add(allocation.budget.id);
  }
  const quantitySum = allocations.reduce((sum, allocation) => sum + allocation.quantity, 0);
  if (quantitySum !== parent.quantity) {
    return fail('quantity-mismatch', `분할 수량 합 ${quantitySum}이 원본 수량 ${parent.quantity}과 다릅니다.`, { itemIds: [itemId] });
  }

  // 금액 배분: 단가와 총액이 서로 맞는 경우에만 수량 비례로 배분한다.
  const unit = parent.discountedUnitPrice;
  const unitReliable = unitIsReliable(parent);
  const total = splitSourceAmount(parent);

  let amounts: number[];
  let amountSource: PurchaseItem['priceSource'];
  if (unitReliable) {
    amounts = allocations.map((allocation) => allocation.quantity * (unit as number));
    amountSource = parent.priceSource;
    const wrong = allocations.findIndex((a, i) => a.confirmedAmount !== undefined && a.confirmedAmount !== amounts[i]);
    if (wrong >= 0) {
      return fail('amount-mismatch', '확인한 금액이 단가 × 수량과 다릅니다.', { itemIds: [itemId] });
    }
  } else {
    const confirmed = allocations.map((allocation) => allocation.confirmedAmount);
    if (total === null) {
      return fail('amount-unconfirmed', '원본 상품금액이 미확인입니다. 구매 목록에서 먼저 단가를 입력해 주세요.', { itemIds: [itemId] });
    }
    if (confirmed.some((amount) => amount === undefined)) {
      return fail('amount-unconfirmed', '단가를 확정할 수 없어 금액을 배분하지 않았습니다. 분할 행별 금액을 확인해 주세요.',
        { itemIds: [itemId], needsConfirmation: true });
    }
    amounts = confirmed as number[];
    const confirmedSum = amounts.reduce((sum, amount) => sum + amount, 0);
    if (!Number.isSafeInteger(confirmedSum) || confirmedSum !== total) {
      return fail('amount-mismatch', `확인한 금액 합 ${confirmedSum}원이 원본 상품금액 ${total}원과 다릅니다.`,
        { itemIds: [itemId], needsConfirmation: true });
    }
    amountSource = 'user';
  }

  const createId = options.createId ?? defaultCreateId;
  const usedIds = new Set(items.map((item) => item.id));
  const newIds = allocations.map((_, index) => createId(parent.id, index));
  if (newIds.some((id) => typeof id !== 'string' || id === '' || usedIds.has(id)) || new Set(newIds).size !== newIds.length) {
    return fail('id-collision', '분할 행 ID가 비어 있거나 기존 ID와 겹칩니다.', { itemIds: [itemId] });
  }

  const splitItems: PurchaseItem[] = allocations.map((allocation, index) => {
    const known = unitReliable;
    const discountPerUnit = known && parent.originalUnitPrice !== null && parent.originalUnitPrice >= (unit as number)
      ? parent.originalUnitPrice - (unit as number) : null;
    return {
      ...parent,
      id: newIds[index],
      parentItemId: parent.id,
      budgetId: allocation.budget.id,
      budgetName: allocation.budget.name,
      quantity: allocation.quantity,
      // 표시 금액은 원본 행의 것이므로 분할 행에는 계산된 금액만 둔다.
      displayedOriginalAmount: null,
      displayedPayableAmount: null,
      calculatedAmount: amounts[index],
      discountedUnitPrice: known ? unit : null,
      originalUnitPrice: known ? parent.originalUnitPrice : null,
      discountAmount: discountPerUnit === null ? null : discountPerUnit * allocation.quantity,
      priceSource: amountSource,
      priceVerified: known ? parent.priceVerified : false,
      // 단가대로 나눈 금액만 원본의 사용자 확인을 이어받는다.
      userVerified: known ? parent.userVerified : false,
      // 배송비 부담 예산은 확정하지 않는다.
      shippingFeeConfirmed: false,
      warnings: [...parent.warnings],
      sourceEvidence: [...parent.sourceEvidence],
    };
  });

  return {
    ok: true,
    items: [...items, ...splitItems],
    splitItems,
    shippingBudgetDecisionGroupIds: parent.shippingGroupId === null ? [] : [parent.shippingGroupId],
  };
}

/** 분할 행을 제거해 원본을 다시 나눌 수 있게 한다. 원본 행은 변경하지 않는다. */
export function clearBudgetSplit(items: readonly PurchaseItem[], parentItemId: string): ClearSplitResult {
  if (!items.some((item) => item.id === parentItemId)) {
    return fail('item-not-found', '분할을 해제할 원본 품목을 찾을 수 없습니다.', { itemIds: [parentItemId] });
  }
  if (!hasChildren(items, parentItemId)) {
    return fail('invalid-allocation', '분할되지 않은 품목입니다.', { itemIds: [parentItemId] });
  }
  return { ok: true, items: items.filter((item) => item.parentItemId !== parentItemId) };
}

/** 합계 집계용 목록. 분할된 원본은 제외하고 분할 행은 포함해 이중 집계를 막는다. */
export function countableItems(items: readonly PurchaseItem[]): PurchaseItem[] {
  const parents = new Set(items.map((item) => item.parentItemId).filter((id): id is string => id !== null));
  return items.filter((item) => !parents.has(item.id));
}

/**
 * 한 배송 그룹 안에 서로 다른 예산이 섞인 그룹을 알려 준다. 그룹 배송비는 한 번만 집계하므로
 * 담당자가 부담 예산을 정해야 한다. decidedGroups에 부담 예산이 지정된 그룹을 넘기면 제외한다.
 */
export function shippingGroupsNeedingBudget(
  items: readonly PurchaseItem[],
  decidedGroups: readonly { id: string; budgetId: string | null }[] = [],
): { groupId: string; budgetIds: string[] }[] {
  const decided = new Set(decidedGroups.filter((group) => group.budgetId !== null).map((group) => group.id));
  const budgetsByGroup = new Map<string, Set<string>>();
  for (const item of countableItems(items)) {
    if (item.shippingGroupId === null || item.budgetId === null) continue;
    const set = budgetsByGroup.get(item.shippingGroupId) ?? new Set<string>();
    set.add(item.budgetId);
    budgetsByGroup.set(item.shippingGroupId, set);
  }
  return [...budgetsByGroup]
    .filter(([groupId, budgets]) => budgets.size > 1 && !decided.has(groupId))
    .map(([groupId, budgets]) => ({ groupId, budgetIds: [...budgets] }));
}
