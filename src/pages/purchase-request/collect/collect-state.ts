import type { PurchaseItem, Shop } from '../../../parsers/types.ts';
import { editItem, selectDraftItems } from '../model.ts';

/** 이 개수까지는 묻지 않고 바로 담는다. 넘으면 살 것만 고르게 한다. */
export const AUTO_ADD_LIMIT = 15;

/** 붙여넣은 품목을 바로 담을지, 고르게 할지. 고르게 할 때 너무 많이 선택돼 있으면 모두 해제해 둔다. */
export function planImport(found: readonly PurchaseItem[], hasDuplicates: boolean): { mode: 'add' | 'pick'; drafts: PurchaseItem[] } {
  const chosen = selectDraftItems(found).length;
  if (chosen > AUTO_ADD_LIMIT) return { mode: 'pick', drafts: found.map(item => item.selected ? editItem(item, { selected: false }) : item) };
  return { mode: chosen > 0 && !hasDuplicates ? 'add' : 'pick', drafts: [...found] };
}

/** 같은 장바구니를 다시 붙여넣었는지 비교하는 값. 원문은 남기지 않는다. 체크만 바꿔 다시 복사한 것은 다른 내용이다. */
export const importFingerprint = (found: readonly PurchaseItem[]): string => JSON.stringify(
  found.map(item => [item.shop, item.seller, item.productName, item.option, item.quantity, item.calculatedAmount, item.selected]));

export type BatchSummary = { key: string; shop: Shop; count: number; amount: number; linked: number };

/** 구매 목록을 붙여넣은 묶음별로 요약한다. 저장한 초안을 다시 열어도 같은 요약을 만든다. */
export function batchSummaries(items: readonly PurchaseItem[]): BatchSummary[] {
  const batches = new Map<string, BatchSummary>();
  for (const item of items) {
    const batch = batches.get(item.importBatchId) ?? { key: item.importBatchId, shop: item.shop, count: 0, amount: 0, linked: 0 };
    if (item.selected) {
      batch.count += 1;
      batch.amount += item.calculatedAmount ?? 0;
      if (item.productUrl !== null) batch.linked += 1;
    }
    batches.set(item.importBatchId, batch);
  }
  return [...batches.values()];
}

/** 모든 품목의 예산이 같으면 그 이름. 보내기 화면의 예산 칸 처음 값이다. */
export function sharedBudgetName(items: readonly PurchaseItem[]): string {
  const names = new Set(items.map(item => item.budgetName));
  return names.size === 1 ? [...names][0] ?? '' : '';
}
