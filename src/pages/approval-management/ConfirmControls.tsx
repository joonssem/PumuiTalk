import React, { useEffect, useId, useRef, useState } from 'react';
import type { MessageItem } from '../../messenger/index.ts';
import type { ShippingTarget } from '../../domain/approval/confirmations.ts';
import { shopNames } from '../../domain/shop.ts';

const won = (value: number) => value.toLocaleString('ko-KR') + '원';
/** 쉼표를 허용하는 정수. 읽을 수 없으면 null. */
export function readInteger(text: string, min: number): number | null {
  const digits = text.replace(/[,\s원]/g, '');
  if (!/^\d+$/.test(digits)) return null;
  const value = Number(digits);
  return Number.isSafeInteger(value) && value >= min ? value : null;
}

/** 한글 조합 중이 아닐 때 Enter로 저장한다. */
const onEnter = (save: () => void) => (event: React.KeyboardEvent) => {
  if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
  event.preventDefault();
  save();
};

/** 저장하면 누른 버튼이 사라지므로 바뀐 자리의 첫 버튼이나 입력 칸으로 초점을 옮긴다. */
function useSwapFocus(state: string) {
  const box = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    box.current?.querySelector<HTMLElement>('input,button')?.focus();
  }, [state]);
  return { box, mark: () => { moved.current = true; } };
}

/** 품목 한 줄의 수량·금액 확인. 확인 전이면 바로 확인하거나 고칠 수 있다. */
export function ItemConfirm({ item, edited, onConfirm, onReset }: {
  item: MessageItem; edited: boolean;
  onConfirm: (quantity: number, amount: number) => void; onReset: () => void;
}) {
  const id = useId();
  const pending = item.quantity === null || item.amount.value === null || item.amount.status !== 'confirmed';
  const missing = item.quantity === null || item.amount.value === null;
  const [editing, setEditing] = useState(false);
  const open = editing || missing;
  const [quantity, setQuantity] = useState(item.quantity?.toString() ?? '');
  const [amount, setAmount] = useState(item.amount.value?.toString() ?? '');
  const [error, setError] = useState('');
  // 받은 값으로 되돌리면 입력하던 값도 버린다.
  useEffect(() => { if (!edited) { setQuantity(item.quantity?.toString() ?? ''); setAmount(item.amount.value?.toString() ?? ''); } }, [edited]);
  const { box, mark } = useSwapFocus(`${open}-${pending}-${edited}`);
  const name = `${item.number}번 ${item.productName}`;
  function save() {
    const q = readInteger(quantity, 1), a = readInteger(amount, 0);
    if (q === null || a === null) { setError('수량은 1 이상, 금액은 0 이상의 숫자로 입력해 주세요.'); return; }
    setError(''); mark(); setEditing(false); onConfirm(q, a);
  }
  function startEdit() {
    setQuantity(item.quantity?.toString() ?? ''); setAmount(item.amount.value?.toString() ?? '');
    mark(); setEditing(true);
  }
  return <div className="am-confirm" ref={box}>
    {open ? <>
      <label>수량<input type="text" inputMode="numeric" aria-label={`${name} 수량`} aria-describedby={error ? id : undefined} value={quantity} onKeyDown={onEnter(save)} onChange={event => setQuantity(event.target.value)} /></label>
      <label>금액 합계<input type="text" inputMode="numeric" aria-label={`${name} 금액 합계`} aria-describedby={error ? id : undefined} value={amount} onKeyDown={onEnter(save)} onChange={event => setAmount(event.target.value)} /></label>
      <button type="button" className="am-btn" aria-label={`${name} 수량과 금액 확인`} onClick={save}>확인</button>
      {editing && <button type="button" className="am-btn am-btn--link" aria-label={`${name} 고치기 취소`} onClick={() => { setError(''); mark(); setEditing(false); }}>취소</button>}
      {error && <span id={id} className="am-sub" role="alert">{error}</span>}
    </> : <>
      {pending && <button type="button" className="am-btn" aria-label={`${name} 금액 ${won(item.amount.value as number)} 확인`}
        onClick={() => { mark(); onConfirm(item.quantity as number, item.amount.value as number); }}>금액 확인</button>}
      <button type="button" className="am-btn am-btn--link" aria-label={`${name} 수량·금액 고치기`} onClick={startEdit}>고치기</button>
      {edited && <><span className="am-sub">✓ 담당자 확인</span>
        <button type="button" className="am-btn am-btn--link" aria-label={`${name} 받은 값으로 되돌리기`} onClick={() => { mark(); onReset(); }}>되돌리기</button></>}
    </>}
  </div>;
}

/** 업체(배송 그룹)별 배송비 확정. 받은 배송비는 제안값으로 채워 두고 사람이 눌러야 확정한다. */
export function ShippingConfirm({ target, confirmedFee, onConfirm, onReset }: {
  target: ShippingTarget; confirmedFee: number | null; onConfirm: (fee: number) => void; onReset: () => void;
}) {
  const errorId = useId();
  const [fee, setFee] = useState((confirmedFee ?? target.received)?.toString() ?? '');
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  const settled = confirmedFee !== null ? confirmedFee : target.receivedConfirmed ? target.received : null;
  const { box, mark } = useSwapFocus(`${settled}-${editing}`);
  const value = readInteger(fee, 0);
  const name = target.seller ?? `${target.itemNumbers.join(', ')}번 품목`;
  function save(next: number | null) {
    if (next === null) { setError('배송비를 숫자로 입력해 주세요. 없으면 ‘무료’를 누르세요.'); return; }
    setError(''); setFee(String(next)); mark(); setEditing(false); onConfirm(next);
  }
  return <li className={'am-fact' + (settled === null ? ' am-fact--todo' : '')}>
    <strong>{target.groupLabel ? target.groupLabel + ' · ' : ''}{target.shop ? shopNames[target.shop] + ' · ' : ''}{target.seller ?? '업체 미확인'}</strong>
    <div className="am-confirm" ref={box}>
      {settled !== null && !editing ? <>
        <span>✓ 배송비 확정 {won(settled)}</span>
        <button type="button" className="am-btn am-btn--link" aria-label={`${name} 배송비 고치기`} onClick={() => { setFee(String(settled)); mark(); setEditing(true); }}>고치기</button>
        {confirmedFee !== null && <button type="button" className="am-btn am-btn--link" aria-label={`${name} 배송비 받은 값으로 되돌리기`} onClick={() => { mark(); setFee(target.received?.toString() ?? ''); onReset(); }}>되돌리기</button>}
      </> : <>
        <span>{editing && settled !== null ? `배송비 고치는 중 · 지금 ${won(settled)}` : '▲ 배송비 미확인'}{settled === null && target.received !== null && ` · 참고 ${won(target.received)}`}</span>
        <label>배송비<input type="text" inputMode="numeric" aria-label={`${name} 배송비`} aria-describedby={error ? errorId : undefined} value={fee} onKeyDown={onEnter(() => save(value))} onChange={event => setFee(event.target.value)} /></label>
        <button type="button" className="am-btn" aria-label={`${name} 배송비 ${value !== null ? won(value) + ' ' : ''}확정`} onClick={() => save(value)}>{value !== null ? `${won(value)} 확정` : '확정'}</button>
        <button type="button" className="am-btn" aria-label={`${name} 무료배송으로 확정`} onClick={() => save(0)}>무료</button>
        {editing && settled !== null && <button type="button" className="am-btn am-btn--link" aria-label={`${name} 배송비 고치기 취소`} onClick={() => { setError(''); setFee(String(settled)); mark(); setEditing(false); }}>취소</button>}
        {error && <span id={errorId} className="am-sub" role="alert">{error}</span>}
      </>}
    </div>
    <p>{target.groupLabel !== null && `부담 예산 ${target.budgetName ?? '미지정'} · `}품목 번호 {target.itemNumbers.join(', ') || '미확인'}</p>
  </li>;
}
