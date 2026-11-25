import { countableItems } from '../../../domain/budget/index.ts';
import type { PurchaseItem, ShippingGroup } from '../../../parsers/types.ts';

type BudgetCandidate = { id: string; name: string };
export function budgetCandidates(group: ShippingGroup, items: readonly PurchaseItem[]): BudgetCandidate[] {
  const members = new Set(group.itemIds);
  const candidates = new Map<string, BudgetCandidate>();
  for (const item of countableItems(items)) {
    const belongs = item.shippingGroupId === group.id
      || (item.shippingGroupId === null && (members.has(item.id) || (item.parentItemId !== null && members.has(item.parentItemId))));
    if (!belongs || !item.selected || item.budgetId === null || candidates.has(item.budgetId)) continue;
    candidates.set(item.budgetId, { id: item.budgetId, name: item.budgetName?.trim() || item.budgetId });
  }
  return [...candidates.values()];
}

type Confirmation = { ok: true; fee: number; budgetId: string | null } | { ok: false; message: string };
export function validateConfirmation(input: string, selectedBudget: string, budgets: readonly BudgetCandidate[], requireChoice = budgets.length > 1): Confirmation {
  const value = input.trim();
  const fee = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(fee)) {
    return { ok: false, message: '배송비를 0 이상의 정수로 입력해 주세요.' };
  }
  if (fee === 0) return { ok: true, fee, budgetId: null };
  if (requireChoice && !budgets.some(budget => budget.id === selectedBudget)) {
    return { ok: false, message: '배송비를 부담할 예산을 선택해 주세요.' };
  }
  return { ok: true, fee, budgetId: requireChoice ? selectedBudget : budgets[0]?.id ?? null };
}
