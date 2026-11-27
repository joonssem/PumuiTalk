import { clearBudgetSplit } from '../../../domain/budget/index.ts';
import { isAmountConfirmed } from '../../../domain/purchase/amount.ts';
import { applyPriceBasis, DEFAULT_PRICE_BASIS } from '../../../domain/purchase/price-basis.ts';
import type { PriceBasis } from '../../../domain/purchase/price-basis.ts';
import type { PurchaseItem } from '../../../parsers/types.ts';
import type { PurchaseDraft } from '../../../storage/purchase-draft.ts';

export const priceBasisNames: Record<PriceBasis, string> = { 'before-coupon': '쿠폰 적용 전', 'after-coupon': '쿠폰 적용 후' };

/** 기준이 없는 옛 초안의 품목은 장바구니의 쿠폰 적용 후 금액이다. */
export function initialPriceBasis(restored: PurchaseDraft | null): PriceBasis {
  return restored?.priceBasis ?? (restored?.items.length ? 'after-coupon' : DEFAULT_PRICE_BASIS);
}

export type PriceBasisCounts = {
  changed: number;
  /** 직접 고쳤거나 예산을 나눠 바꾸지 않은 품목. */
  skipped: number;
  /** 금액이 바뀐 품목 중 새 금액이 소계와 대조되지 않아 확인 전인 품목. */
  unconfirmed: number;
};

/** 담기 전 품목과 구매 목록에 같은 기준을 적용한다. */
export function switchPriceBasis(drafts: readonly PurchaseItem[], items: readonly PurchaseItem[], basis: PriceBasis)
  : PriceBasisCounts & { drafts: PurchaseItem[]; items: PurchaseItem[] } {
  const results = [applyPriceBasis(drafts, basis), applyPriceBasis(items, basis)];
  const unconfirmed = results.reduce((sum, result) => {
    const changed = new Set(result.changedIds);
    return sum + result.items.filter(item => changed.has(item.id) && !isAmountConfirmed(item)).length;
  }, 0);
  return {
    drafts: results[0].items, items: results[1].items, unconfirmed,
    changed: results[0].changedIds.length + results[1].changedIds.length,
    skipped: results[0].skippedIds.length + results[1].skippedIds.length,
  };
}

/**
 * 분할을 해제하고 돌아온 원본에 현재 기준을 적용한다. 분할한 동안의 기준 전환은 원본을 건너뛰므로,
 * 그대로 두면 이전 기준 금액이 선택 표시와 어긋난다.
 */
export function clearSplitWithBasis(items: readonly PurchaseItem[], parentItemId: string, basis: PriceBasis) {
  const result = clearBudgetSplit(items, parentItemId);
  if (!result.ok) return result;
  const applied = applyPriceBasis(result.items.filter(item => item.id === parentItemId), basis);
  const parent = applied.items[0];
  const changed = applied.changedIds.length > 0;
  return {
    ok: true as const,
    items: result.items.map(item => item.id === parentItemId ? parent : item),
    notice: [
      '수량 분할을 해제했습니다.',
      changed ? `원본 금액을 ${priceBasisNames[basis]} 기준으로 맞췄어요.` : '',
      changed && !isAmountConfirmed(parent) ? `이 품목은 '확인 전'이니 금액을 확인해 주세요.` : '',
    ].filter(Boolean).join(' '),
  };
}

export function priceBasisNotice(basis: PriceBasis, { changed, skipped, unconfirmed }: PriceBasisCounts): string {
  return [
    `예상단가를 ${priceBasisNames[basis]} 기준으로 맞췄어요.`,
    changed ? `${changed}개 품목의 금액을 바꿨어요. 바뀐 품목의 직접 확인 표시는 해제돼요.` : '금액이 바뀐 품목은 없어요.',
    !changed ? '' : unconfirmed
      ? `그중 ${unconfirmed}개는 '확인 전'이니 금액을 확인해 주세요.`
      : '바뀐 금액은 모두 장바구니 소계와 맞아 확인 상태예요.',
    changed ? '무료 조건 배송비는 다시 확인해야 할 수 있어요.' : '',
    skipped ? `직접 고쳤거나 예산을 나눈 ${skipped}개 품목은 바꾸지 않았어요.` : '',
  ].filter(Boolean).join(' ');
}
