import React from 'react';
import type { PurchaseItem } from '../../../parsers/types.ts';
import './purchase-status.css';

function needsAmountCheck(item: PurchaseItem): boolean {
  return item.calculatedAmount === null || (!item.priceVerified && !item.userVerified);
}

function needsBudget(item: PurchaseItem): boolean {
  return item.budgetId === null;
}

export function PurchaseStatusSummary({
  items,
  countLabel = '품목 수',
  totalCount,
  label = '구매 품목 상태 요약',
}: {
  items: readonly PurchaseItem[];
  countLabel?: string;
  totalCount?: number;
  label?: string;
}) {
  const amountsToCheck = items.filter(needsAmountCheck).length;
  const budgetsToAssign = items.filter(needsBudget).length;

  return <dl className="purchase-status-summary" aria-label={label}>
    <div><dt>{countLabel}</dt><dd>{totalCount === undefined ? `${items.length}개` : `${items.length}개 / 전체 ${totalCount}개`}</dd></div>
    <div data-attention={amountsToCheck > 0}><dt>금액 확인 전</dt><dd>{amountsToCheck}개</dd></div>
    <div data-attention={budgetsToAssign > 0}><dt>예산 미지정</dt><dd>{budgetsToAssign}개</dd></div>
  </dl>;
}

export function PurchaseItemStatus({ item }: { item: PurchaseItem }) {
  const amountPending = needsAmountCheck(item);
  const budgetPending = needsBudget(item);
  const name = item.productName.trim() || '상품명 없는 품목';

  return <ul className="purchase-item-status" aria-label={`${name} 상태`}>
    <li data-attention={amountPending}>{amountPending ? '금액 확인 전' : '금액 확인됨'}</li>
    <li data-attention={budgetPending}>{budgetPending ? '예산 미지정' : '예산 지정됨'}</li>
  </ul>;
}
