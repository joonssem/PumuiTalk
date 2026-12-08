import React, { useState } from 'react';
import type { PurchaseItem } from '../../../parsers/types.ts';
import { editItem, shopNames } from '../model.ts';

const number = (text: string, min: number) => {
  if (!/^\d+$/.test(text)) return null;
  const value = Number(text);
  return Number.isSafeInteger(value) && value >= min ? value : null;
};

function Row({ item, onChange }: { item: PurchaseItem; onChange: (item: PurchaseItem) => void }) {
  const missing = item.selected && (!item.productName.trim() || item.calculatedAmount === null || item.quantity === null);
  // 값을 채우는 동안 칸이 닫히지 않도록, 빠진 값이 있던 줄은 연 채로 둔다.
  const [open, setOpen] = useState(missing);
  const name = [item.productName.trim() || '상품명 없는 품목', item.option].filter(Boolean).join(' ');
  const update = (changes: Partial<PurchaseItem>) => onChange(editItem(item, changes));
  return <li data-selected={item.selected}>
    <div className="send-row">
      <label className="send-pick"><input type="checkbox" aria-label={`${name} 사기`} checked={item.selected} onChange={event => update({ selected: event.target.checked })} /></label>
      <span className="send-name"><strong>{item.productName.trim() || '상품명 없음'}</strong>{item.option && <span>{item.option}</span>}
        <small>{shopNames[item.shop]}{item.seller && ` · ${item.seller}`}</small>
        {missing && <small className="send-missing">▲ 장바구니에서 읽지 못한 값이 있어요. 채워 주세요.</small>}</span>
      <span className="send-quantity">{item.quantity === null ? '수량 미확인' : `${item.quantity}${item.unit ?? '개'}`}</span>
      <strong className="send-amount">{item.calculatedAmount === null ? '금액 미확인' : `${item.calculatedAmount.toLocaleString('ko-KR')}원`}</strong>
      {item.parentItemId === null && <button type="button" className="text-button" aria-expanded={open} aria-label={`${name} ${open ? '고치기 닫기' : '고치기'}`} onClick={() => setOpen(!open)}>{open ? '닫기' : '고치기'}</button>}
    </div>
    {open && item.parentItemId === null && <div className="send-edit">
      <label className="field wide">상품명<input value={item.productName} onChange={event => update({ productName: event.target.value })} /></label>
      <label className="field">옵션<input value={item.option ?? ''} onChange={event => update({ option: event.target.value || null })} /></label>
      <label className="field">수량<input type="number" min="1" step="1" value={item.quantity ?? ''} onChange={event => update({ quantity: number(event.target.value, 1) })} /></label>
      <label className="field">한 개 값(원)<input type="number" min="0" step="1" value={item.discountedUnitPrice ?? ''} onChange={event => update({ discountedUnitPrice: number(event.target.value, 0) })} /></label>
    </div>}
  </li>;
}

/** 보내기 화면의 물품 목록. 안 살 물품은 체크를 풀고, 틀린 값만 펼쳐 고친다. */
export function SendItemList({ items, onChange }: { items: readonly PurchaseItem[]; onChange: (item: PurchaseItem) => void }) {
  return <ul className="send-list">{items.map(item => <Row key={item.id} item={item} onChange={onChange} />)}</ul>;
}
