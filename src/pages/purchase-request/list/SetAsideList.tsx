import React, { useEffect, useRef, useState } from 'react';
import type { PurchaseItem } from '../../../parsers/types.ts';
import { shopNames } from '../model.ts';
import './list.css';

const won = (value: number | null) => value === null ? '미확인' : `${value.toLocaleString('ko-KR')}원`;

/** 담을 때 뺀 상품. 접어 두며 여기서 다시 담을 수 있다. */
export function SetAsideList({ items, onRestore }: { items: readonly PurchaseItem[]; onRestore: (item: PurchaseItem) => void }) {
  const list = useRef<HTMLUListElement>(null);
  const [focusAt, setFocusAt] = useState<number | null>(null);
  // 누른 버튼이 사라지므로 같은 자리의 다음 버튼으로 초점을 옮긴다.
  useEffect(() => {
    if (focusAt === null) return;
    const buttons = list.current?.querySelectorAll('button');
    if (buttons?.length) buttons[Math.min(focusAt, buttons.length - 1)].focus();
    setFocusAt(null);
  }, [focusAt, items]);
  if (items.length === 0) return null;
  return <details className="set-aside">
    <summary>빼 둔 상품 {items.length}개 · 메시지에 담기지 않아요</summary>
    <ul ref={list}>{items.map((item, index) => <li key={item.id}>
      <div className="set-aside-info">
        <strong>{item.productName || '상품명 없음'}</strong>
        {item.option && <span>옵션 {item.option}</span>}
        <span>{shopNames[item.shop]} · {item.seller || '판매처 미확인'} · 수량 {item.quantity ?? '미확인'} · 상품금액 {won(item.calculatedAmount)}</span>
        {item.warnings.map((warning, at) => <span key={at} className="set-aside-reason">{warning.message}</span>)}
      </div>
      <button type="button" aria-label={`${[item.productName || '상품명 없는 품목', item.option].filter(Boolean).join(' ')} 다시 담기`}
        onClick={() => { setFocusAt(index); onRestore(item); }}>다시 담기</button>
    </li>)}</ul>
  </details>;
}
