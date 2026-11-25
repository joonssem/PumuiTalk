import type { PurchaseItem } from '../../../parsers/types.ts';
import { isAmountConfirmed } from '../../../domain/purchase/amount.ts';
import type { ShippingCard } from '../shipping/shipping-cards.ts';

/** 구매 목록 품목 카드의 상태. 선택 해제(off) · 남은 항목 있음(todo) · 완료(done). */
export type ItemTodo = { state: 'off' | 'todo' | 'done'; todos: string[]; deferred: boolean };

/** 이 품목에서 담는 사람이 아직 입력·확인할 것. 담당자에게 맡긴 배송비는 남은 항목에 넣지 않는다. */
export function itemTodo(item: PurchaseItem, card?: ShippingCard): ItemTodo {
  if (!item.selected) return { state: 'off', todos: [], deferred: false };
  // 상품명이 없는 품목은 메시지에서 빠지므로 이름부터 알린다.
  if (!item.productName.trim()) return { state: 'todo', todos: ['상품명 입력 필요'], deferred: false };
  const shipping = card?.itemStates[item.id];
  const todos = [
    item.budgetId === null ? '예산 입력 필요' : '',
    item.calculatedAmount === null ? '금액 입력 필요' : isAmountConfirmed(item) ? '' : '금액 확인 전',
    shipping !== 'pending' ? '' : card?.reason === 'user-recheck' ? '배송비 다시 확인' : '배송비 확인 전',
  ].filter(Boolean);
  return { state: todos.length ? 'todo' : 'done', todos, deferred: shipping === 'deferred' };
}
