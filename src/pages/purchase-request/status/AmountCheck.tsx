import React, { useId } from 'react';
import type { PurchaseItem } from '../../../parsers/types.ts';
import { canConfirmAmount, isAmountConfirmed, setAmountConfirmed } from '../../../domain/purchase/amount.ts';
import './purchase-status.css';

function hint(item: PurchaseItem): string {
  if (item.calculatedAmount === null) return '상품금액이 필요합니다. 수량과 단가를 입력해 주세요.';
  const amount = `상품금액 ${item.calculatedAmount.toLocaleString('ko-KR')}원`;
  if (item.priceVerified) return `${amount} · 장바구니 업체 소계와 품목 합이 맞아 확인됐습니다(소계 대조).`;
  return item.userVerified ? `${amount} · 직접 확인함` : `${amount}이 맞으면 체크해 주세요.`;
}

/** 품목별 '금액 확인' 체크. 소계 대조로 확인된 금액은 풀 수 없고, 상품금액이 없으면 확인할 수 없다. */
export function AmountCheck({ item, onChange }: { item: PurchaseItem; onChange: (item: PurchaseItem) => void }) {
  const hintId = useId();
  return <div className="amount-check">
    <label className="check">
      <input type="checkbox" aria-label={`${item.productName} 금액 확인`} aria-describedby={hintId}
        checked={isAmountConfirmed(item)} disabled={!canConfirmAmount(item) || item.priceVerified}
        data-need-focus={item.selected && canConfirmAmount(item) && !isAmountConfirmed(item) ? 'amount' : undefined}
        onChange={event => onChange(setAmountConfirmed(item, event.target.checked))} />
      <span>금액 확인</span>
    </label>
    <span id={hintId} className="amount-check-hint">{hint(item)}</span>
  </div>;
}
