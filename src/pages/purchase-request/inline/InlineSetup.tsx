import React, { useEffect, useId, useRef, useState } from 'react';
import { restoreRemovedFocus } from '../removed-focus.ts';
import type { PurchaseItem } from '../../../parsers/types.ts';
import { SplitEditor } from '../budget/BudgetControls.tsx';
import type { BudgetChoice, BudgetControlsProps } from '../budget/BudgetControls.tsx';
import type { ShippingCard } from '../shipping/shipping-cards.ts';
import type { PendingCounts, StepInfo } from './inline-state.ts';
import './inline.css';

/** 품목 카드 안에서 예산을 입력하고 수량을 나눈다. 일괄·상세 컨트롤과 같은 콜백을 쓴다. */
export function InlineBudget({ item, recentBudgets, favoriteBudgets, onAssignBudget, onSplitItem, onClearSplit }: {
  item: PurchaseItem;
  recentBudgets: readonly BudgetChoice[];
  favoriteBudgets: readonly BudgetChoice[];
  onAssignBudget: BudgetControlsProps['onAssignBudget'];
  onSplitItem: BudgetControlsProps['onSplitItem'];
  onClearSplit: BudgetControlsProps['onClearSplit'];
}) {
  const id = useId();
  const [text, setText] = useState(item.budgetName ?? '');
  const [open, setOpen] = useState(false);
  const region = useRef<HTMLDivElement>(null);
  const keyboard = useRef(false);
  useEffect(() => setText(item.budgetName ?? ''), [item.budgetName]);
  const listId = id + '-list';
  const choices = [...favoriteBudgets, ...recentBudgets];
  const commit = () => {
    const name = text.trim();
    if (!name || name === (item.budgetName ?? '')) return;
    const match = choices.find(choice => choice.name === name);
    onAssignBudget([item.id], { id: match?.id ?? null, name });
  };
  const split = item.parentItemId !== null;
  const needed = item.selected && item.budgetId === null && !split;
  const itemName = item.productName.trim() || '상품명 없는 품목';
  return <div className="inline-budget" ref={region} onKeyDownCapture={() => { keyboard.current = true; }} onPointerDownCapture={() => { keyboard.current = false; }}>
    <div className="inline-field" data-todo={needed ? 'true' : undefined}>
      <label htmlFor={id}>예산{needed && <span className="todo-tag">▲ 입력 필요</span>}</label>
      <input id={id} aria-label={`${itemName} 예산`} list={listId} value={text} placeholder="예산명 입력 또는 선택"
        data-need-focus={needed ? 'budget' : undefined}
        onChange={event => setText(event.target.value)} onBlur={commit}
        onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); commit(); } }} />
      <datalist id={listId}>{choices.map((choice, index) => <option key={`${choice.id ?? choice.name}-${index}`} value={choice.name} />)}</datalist>
    </div>
    {split
      ? <button type="button" className="text-button" aria-label={`${itemName} 분할 해제`} onClick={event => {
        const doc = event.currentTarget.ownerDocument;
        restoreRemovedFocus(event.detail === 0 ? event.currentTarget : null, () => [doc.getElementById(`item-card-${item.parentItemId}`), doc.querySelector<HTMLElement>('#purchase-items h2')]);
        onClearSplit(item.parentItemId as string);
      }}>분할 해제</button>
      : <button type="button" className="text-button" aria-expanded={open} aria-label={`${itemName} 수량 분할`} onClick={() => setOpen(value => !value)}>{open ? '분할 닫기' : '수량 분할'}</button>}
    {open && !split && <div className="inline-split">
      <SplitEditor item={item} onSplitItem={(itemId, allocations) => {
        const doc = region.current?.ownerDocument;
        const active = doc?.activeElement;
        const origin = keyboard.current && active && region.current?.contains(active) ? active as HTMLElement : null;
        const result = onSplitItem(itemId, allocations);
        if (result.ok && doc) restoreRemovedFocus(origin, () => [
          [...doc.querySelectorAll<HTMLElement>('#purchase-items [data-parent-item-id]')].find(element => element.dataset.parentItemId === itemId) ?? null,
          doc.querySelector<HTMLElement>('#purchase-items h2'),
        ]);
        return result;
      }} recentBudgets={recentBudgets} favoriteBudgets={favoriteBudgets} />
    </div>}
  </div>;
}

/** 처음으로 찾은 대상으로 이동해 초점을 준다. 앞의 선택자를 먼저 찾는다. */
function jumpTo(selectors: readonly string[]): HTMLElement | null {
  for (const selector of selectors) {
    const target = document.querySelector<HTMLElement>(selector);
    if (!target) continue;
    target.scrollIntoView({ block: 'center' });
    target.focus();
    return target;
  }
  return null;
}

const targets = {
  budget: ['#purchase-items [data-need-focus="budget"]'],
  amount: ['#purchase-items [data-need-focus="amount"]'],
  shipping: ['#shipping-check [data-need-focus="shipping"]'],
  deferred: ['#shipping-check [data-shipping-state="deferred"]'],
};

const won = (value: number) => `${value.toLocaleString('ko-KR')}원`;

/** 품목 카드의 배송비 상태 한 줄. 확인은 아래 '배송비 확인'에서 한다. */
export function ItemShipping({ item, cards }: { item: PurchaseItem; cards: readonly ShippingCard[] }) {
  const card = item.selected ? cards.find(entry => entry.itemIds.includes(item.id)) : undefined;
  if (!card) return null;
  const status = card.itemStates[item.id];
  const chip = status === 'confirmed' ? `✓ 직접 확인함 · ${won(card.confirmedFee ?? 0)}`
    : status === 'deferred' ? '→ 담당자에게 맡김'
      : card.reason === 'user-recheck' ? '▲ 배송비 다시 확인' : '▲ 배송비 확인 전';
  const action = status === 'pending' ? '배송비 확인하러 가기' : '배송비 보기';
  const jump = () => {
    const target = [...document.querySelectorAll<HTMLElement>('#shipping-check [data-shipping-card]')]
      .find(element => element.dataset.shippingCard === card.key);
    target?.scrollIntoView({ block: 'center' });
    target?.focus();
  };
  const itemName = item.productName.trim() || '상품명 없는 품목';
  return <div className="inline-shipping" data-todo={status === 'pending' ? 'true' : undefined}><div className="inline-shipping-row">
    <span className="inline-chip" data-attention={status !== 'confirmed'}>{chip}</span>
    <button type="button" className="text-button" aria-label={`${itemName} ${action}`} onClick={jump}>{action}</button>
    {card.itemIds.length > 1 && <span className="inline-note">{card.itemIds.length}개 품목 묶음</span>}
  </div></div>;
}

const purposeLink = <a href="#request-info" onClick={event => { event.preventDefault(); jumpTo(['#purpose-input', '#request-info h2']); }}>구매 목적 비어 있음</a>;

/** 목록 위에서 남은 입력과 확인을 나눠 알려 준다. 이동은 아래의 NextCheckBar가 맡는다. */
export function InputProgress({ counts, purposeMissing = false }: { counts: PendingCounts; purposeMissing?: boolean }) {
  const deferred = counts.deferred > 0 && <span>→ 담당자에게 맡김 {counts.deferred}곳</span>;
  const clear = counts.input + counts.unchecked === 0;
  const tile = (count: number, text: string) => <strong className="progress-count" data-zero={count === 0}>{count === 0 ? '✓' : '▲'} {text} {count}건</strong>;
  return <section className="input-progress" data-state={clear && !purposeMissing ? 'done' : 'todo'} aria-label="입력과 확인 요약">
    {clear
      ? <>{purposeMissing
        ? <><strong className="progress-count" data-zero="true">✓ 예산·금액·배송비 확인 완료</strong><span className="progress-purpose">▲ {purposeLink}</span></>
        : <strong className="progress-done">✓ 입력과 확인이 모두 끝났어요</strong>}{deferred}</>
      : <>{tile(counts.input, '입력 필요')}{tile(counts.unchecked, '확인 전')}
        <span>예산 미지정 {counts.budgetItemIds.length}개 · 상품금액 {counts.amountItemIds.length}개 · 배송비 {counts.shippingKeys.length}곳</span>
        {deferred}</>}
  </section>;
}

/** 목록과 배송비 확인을 보는 동안 화면 아래를 따라오는 이동 버튼. 확인을 대신하지 않는다. */
export function NextCheckBar({ counts }: { counts: PendingCounts }) {
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  // 남은 건수가 바뀌면 이전 이동 안내는 지운다.
  useEffect(() => setMessage(''), [counts.input, counts.unchecked]);
  const remaining = counts.input + counts.unchecked;
  if (remaining === 0) return null;
  const next = () => {
    // 안내 순서대로 예산, 상품금액, 배송비를 찾는다.
    const target = jumpTo([...targets.budget, ...targets.amount, ...targets.shipping]);
    setFailed(!target);
    if (!target) { setMessage('이동할 칸이 없습니다. 목록의 검색어와 필터를 확인해 주세요.'); return; }
    const label = target.getAttribute('aria-label') ?? target.querySelector('h3')?.textContent ?? '입력 칸';
    setMessage(`이동한 곳: ${label}`);
  };
  return <div className="next-check">
    <strong>남은 입력·확인 {remaining}건</strong>
    <button type="button" onClick={next}>다음 확인할 곳</button>
    {/* 이동한 곳은 초점으로 보이므로 보조기기에만 읽고, 이동하지 못한 이유는 화면에도 보인다. */}
    <p role="status" className={failed ? undefined : 'sr-only'}>{message}</p>
  </div>;
}

/** 복사 버튼 위의 남은 항목 요약. 남아 있어도 복사는 막지 않는다. */
export function SendCheck({ counts, purposeMissing = false }: { counts: PendingCounts; purposeMissing?: boolean }) {
  const headingId = useId();
  const link = (count: number, text: string, anchor: string, selectors: readonly string[]) => count > 0
    && <li><a href={`#${anchor}`} onClick={event => { event.preventDefault(); jumpTo([...selectors, `#${anchor} h2`]); }}>{text}</a></li>;
  const clear = counts.input + counts.unchecked === 0;
  const done = clear && !purposeMissing;
  return <section className="send-check" data-state={done ? 'done' : 'todo'} aria-labelledby={headingId}>
    <h3 id={headingId}>{done ? '✓' : '▲'} 보내기 전 확인</h3>
    {done && <p>입력과 확인이 모두 끝났어요.</p>}
    {clear && purposeMissing && <p>예산·금액·배송비 확인은 끝났어요.</p>}
    {purposeMissing && <p>구매 목적을 비워 두면 메시지 제목이 '(품의) 물품 구입'이 돼요. 그대로도 복사할 수 있어요.</p>}
    {counts.unchecked > 0 && <p>확인 전 {counts.unchecked}건이 있어요. 그대로 보내도 담당자가 알 수 있어요.</p>}
    {counts.input > 0 && <p>입력 필요 {counts.input}건이 있어요. 그대로 보내면 예산이 '미지정'으로 표시돼요.</p>}
    {(purposeMissing || counts.input + counts.unchecked + counts.deferred > 0) && <ul>
      {purposeMissing && <li>{purposeLink}</li>}
      {link(counts.budgetItemIds.length, `예산 미지정 ${counts.budgetItemIds.length}개`, 'purchase-items', targets.budget)}
      {link(counts.amountItemIds.length, `상품금액 확인 전 ${counts.amountItemIds.length}개`, 'purchase-items', targets.amount)}
      {link(counts.shippingKeys.length, `배송비 확인 전 ${counts.shippingKeys.length}곳`, 'shipping-check', targets.shipping)}
      {link(counts.deferred, `담당자에게 맡긴 배송비 ${counts.deferred}곳`, 'shipping-check', targets.deferred)}
    </ul>}
  </section>;
}

const stepMark: Record<StepInfo['status'], string> = { done: '✓', current: '●', todo: '○' };
const stepTargets: Record<StepInfo['id'], readonly string[]> = {
  import: ['#cart-input'],
  add: ['#analysis-results h2', '#purchase-items h2'],
  budget: [...targets.budget, '#purchase-items h2'],
  check: [...targets.amount, ...targets.shipping, '#shipping-check h2', '#purchase-items h2'],
  copy: ['#message-text'],
};

/** 스크롤해도 따라오는 진행 단계. 단계를 누르면 해당 위치로 이동한다. 좁은 화면에서는 현재 단계 한 줄로 접힌다. */
export function StepRail({ steps }: { steps: readonly StepInfo[] }) {
  const [expanded, setExpanded] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const currentIndex = steps.findIndex(step => step.status === 'current');
  const current = steps[currentIndex === -1 ? steps.length - 1 : currentIndex];
  const go = (id: StepInfo['id']) => {
    if (jumpTo(stepTargets[id])) setExpanded(false);
  };
  return <nav className="step-rail" aria-label="진행 단계" data-expanded={expanded}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setExpanded(false); }}
    onKeyDown={event => { if (event.key === 'Escape' && expanded) { event.preventDefault(); setExpanded(false); toggle.current?.focus(); } }}>
    <button ref={toggle} type="button" className="step-rail-toggle" aria-expanded={expanded} aria-controls={listId} onClick={() => setExpanded(value => !value)}>
      <span>단계 {currentIndex === -1 ? steps.length : currentIndex + 1}/{steps.length} · {current.label}</span><span className="step-rail-detail">{current.detail}</span>
    </button>
    <ol id={listId}>{steps.map((step, index) => <li key={step.id}>
      <button type="button" className="step-rail-item" data-status={step.status} aria-current={step.status === 'current' ? 'step' : undefined} onClick={() => go(step.id)}>
        <b aria-hidden="true">{stepMark[step.status]}</b>
        <span><strong>{index + 1}. {step.label}</strong><small>{step.status === 'done' ? '완료' : step.detail}{step.status === 'done' && step.detail !== '완료' ? ` · ${step.detail}` : ''}</small></span>
      </button>
    </li>)}</ol>
  </nav>;
}
