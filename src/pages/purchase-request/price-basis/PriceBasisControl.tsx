import React, { useId } from 'react';
import type { PriceBasis } from '../../../domain/purchase/price-basis.ts';
import { priceBasisNames } from './price-basis-state.ts';
import './price-basis.css';

const choices: PriceBasis[] = ['before-coupon', 'after-coupon'];

/** 두 금액이 있는 품목이 있을 때만 그린다. 선택은 담기 전 품목과 구매 목록에 함께 적용된다. */
export function PriceBasisControl({ basis, notice, onChange }: {
  basis: PriceBasis; notice: string; onChange: (basis: PriceBasis) => void;
}) {
  const name = useId();
  const helpId = useId();
  return <fieldset className="price-basis" aria-describedby={helpId}>
    <legend>예상단가 기준 (G마켓·쿠팡)</legend>
    <div className="price-basis-choices">{choices.map(choice => <label key={choice}>
      <input type="radio" name={name} data-price-basis={choice} checked={basis === choice} onChange={() => onChange(choice)} />
      {priceBasisNames[choice]}
    </label>)}</div>
    <p id={helpId}>쿠폰은 품의 처리 전에 끝날 수 있어 처음에는 적용 전 금액을 써요. 적용 전 합계는 장바구니 결제 금액보다 클 수 있어요. 담기 전 품목과 구매 목록에 함께 적용돼요.</p>
    <p className="price-basis-notice" role="status">{notice}</p>
  </fieldset>;
}
