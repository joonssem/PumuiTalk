import type { PurchaseItem, ShippingGroup } from '../../parsers/types.ts';
import { isAmountConfirmed } from '../../domain/purchase/amount.ts';
import { selectDraftItems } from './model.ts';

/** 담기: 분석 품목을 모두 목록에 넣고, 담지 않는 것은 선택을 해제해 남긴다. */
export function planAdd(drafts: readonly PurchaseItem[], groups: readonly ShippingGroup[]) {
  const chosen = new Set(selectDraftItems(drafts).map(item => item.id));
  const groupIds = new Set(drafts.map(item => item.shippingGroupId));
  return {
    items: drafts.map(item => chosen.has(item.id) || !item.selected ? item : { ...item, selected: false }),
    groups: groups.filter(group => groupIds.has(group.id)),
    chosenCount: chosen.size,
    excludedIds: drafts.filter(item => !chosen.has(item.id)).map(item => item.id),
  };
}

export const addButtonLabel = (chosen: number, excluded: number, duplicates: boolean): string =>
  `${duplicates ? '중복 후보 포함해 담기' : '선택한 품목 담기'} (담는 ${chosen}개 · 빼는 ${excluded}개)`;

export const addNotice = (chosen: number, excluded: number): string => excluded === 0
  ? `${chosen}개 품목을 구매 목록에 추가했습니다.`
  : `담는 ${chosen}개 · 빼는 ${excluded}개로 담았어요. 뺀 상품은 구매 목록의 '빼 둔 상품'에서 다시 담을 수 있어요.`;

/** 담을 때 뺀 품목은 다시 선택하기 전까지 접힌 목록에 둔다. 목록에서 직접 해제한 품목은 제자리에 남긴다. */
export function partitionItems(items: readonly PurchaseItem[], asideIds: ReadonlySet<string>) {
  const isAside = (item: PurchaseItem) => !item.selected && asideIds.has(item.id);
  return { listed: items.filter(item => !isAside(item)), aside: items.filter(isAside) };
}

/** 합계 아래 설명. 선택한 품목의 남은 확인 상태를 따른다. */
export function totalNote(selected: readonly PurchaseItem[]): string {
  if (selected.length === 0) return '배송비 제외';
  const unknown = selected.filter(item => item.calculatedAmount === null).length;
  const unchecked = selected.filter(item => item.calculatedAmount !== null && !isAmountConfirmed(item)).length;
  const notes = [
    unchecked ? `확인 전 금액 ${unchecked}개 포함` : '',
    unknown ? `금액 미확인 ${unknown}개 제외` : '',
  ].filter(Boolean);
  return ['배송비 제외', ...(notes.length ? notes : ['상품금액 확인 완료'])].join(' · ');
}
