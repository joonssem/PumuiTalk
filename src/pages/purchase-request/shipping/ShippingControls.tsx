import React, { useEffect, useId, useRef, useState } from 'react';
import type { ShippingPendingReason } from '../../../domain/shipping/index.ts';
import { shopNames } from '../model.ts';
import type { ShippingCard } from './shipping-cards.ts';
import { validateConfirmation } from './shipping-validation.ts';

type Result = { ok: true } | { ok: false; message: string };

export type ShippingActions = {
  onConfirm: (groupId: string, fee: number, budgetId: string | null) => Result;
  /** 직접 확인한 기록을 지우고 다시 확인한다. */
  onClear: (groupId: string) => void;
  /** 담당자에게 맡긴다. */
  onDefer: (keys: readonly string[]) => Result;
  onResume: (keys: readonly string[]) => void;
  /** 그룹 없는 무료배송 품목의 확인·해제. */
  onFree: (itemIds: readonly string[], confirmed: boolean) => Result;
  onCreate: (itemIds: readonly string[]) => { ok: true; groupId: string } | { ok: false; message: string };
  onRemove: (groupId: string) => void;
};

const won = (value: number) => `${value.toLocaleString('ko-KR')}원`;

function reasonText(card: ShippingCard, reason: ShippingPendingReason): string {
  switch (reason) {
    case 'confirm': return '장바구니에 표시된 배송비가 맞는지 확인해 주세요.';
    case 'conditional': return '무료 조건이 있어요. 이번 주문의 배송비를 확인해 주세요.';
    case 'partial-group': return '장바구니 일부만 담았어요. 표시된 배송비와 다를 수 있어요.';
    case 'no-fee': return card.manual ? '배송비를 직접 확인해 주세요.' : '장바구니에 배송비가 표시되지 않았어요.';
    case 'amount-unknown': return '금액을 모르는 품목이 있어 무료 조건을 판단할 수 없어요.';
    case 'needs-budget': return '여러 예산에 걸친 배송비예요. 부담 예산을 골라 주세요.';
    case 'user-recheck': return '예산이나 담은 품목이 바뀌었어요. 배송비를 다시 확인해 주세요.';
    case 'no-shipping-info': return '배송 정보가 없어요.';
  }
}

function Evidence({ card }: { card: ShippingCard }) {
  const displayed = card.displayedFee === null
    ? card.manual && card.itemsShowFree ? '품목에 무료배송 표시' : '표시 없음'
    : card.displayedFee === 0 ? '무료배송' : won(card.displayedFee);
  const scope = card.kind !== 'group' ? `품목 ${card.itemIds.length}개`
    : `${card.manual ? '직접 고른 품목' : '가져온 묶음'} ${card.bundleSize}개 중 ${card.includedCount}개`;
  const total = card.unknownAmounts ? `내 품목 합계 확인 불가 (금액 모르는 품목 ${card.unknownAmounts}개)` : `내 품목 합계 ${won(card.itemsTotal)}`;
  return <dl className="ship-evidence">
    <div><dt>장바구니 표시값</dt><dd>{displayed}</dd></div>
    {card.expectedFee !== null && card.expectedFee !== card.displayedFee && <div><dt>장바구니 예상 배송비</dt><dd>{won(card.expectedFee)}</dd></div>}
    <div><dt>무료 조건</dt><dd>{card.threshold === null ? '표시 없음' : `${won(card.threshold)} 이상`}</dd></div>
    <div><dt>담은 범위</dt><dd>{scope} · {total}</dd></div>
  </dl>;
}

/** 표시값·무료·직접 입력 중에서 고른다. 미리 골라 두지 않는다. */
export function ChoiceForm({ card, label, value, offerFree, onConfirm }: {
  card: ShippingCard; label: string; value: number | null; offerFree: boolean; onConfirm: (fee: number, budgetId: string | null) => Result;
}) {
  const name = useId();
  const [choice, setChoice] = useState<'value' | 'free' | 'custom' | null>(null);
  const [custom, setCustom] = useState('');
  const [budget, setBudget] = useState('');
  const [error, setError] = useState('');
  const pick = (next: 'value' | 'free' | 'custom') => { setChoice(next); setError(''); };
  const submit = () => {
    if (choice === null) {
      setError(`${[value === null ? '' : '표시값', offerFree ? '무료' : '', '직접 입력'].filter(Boolean).join('·')} 중에서 골라 주세요.`);
      return;
    }
    const checked = validateConfirmation(choice === 'value' ? String(value) : choice === 'free' ? '0' : custom, budget, card.budgets, card.requireBudget);
    const result = checked.ok ? onConfirm(checked.fee, checked.budgetId) : checked;
    setError(result.ok ? '' : result.message);
  };
  return <div className="ship-form">
    <fieldset>
      <legend>배송비 선택</legend>
      {value !== null && <label className="ship-option"><input type="radio" name={name} checked={choice === 'value'} onChange={() => pick('value')} />장바구니 표시값 {won(value)}</label>}
      {offerFree && <label className="ship-option"><input type="radio" name={name} checked={choice === 'free'} onChange={() => pick('free')} />무료 (0원)</label>}
      <div className="ship-option">
        <label><input type="radio" name={name} checked={choice === 'custom'} onChange={() => pick('custom')} />직접 입력</label>
        <input type="text" inputMode="numeric" aria-label={`${label} 배송비 직접 입력 (원)`} placeholder="원" value={custom}
          onChange={event => { setCustom(event.target.value); pick('custom'); }}
          onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing && event.keyCode !== 229) { event.preventDefault(); submit(); } }} />
      </div>
    </fieldset>
    {card.requireBudget && <p className="ship-budget-note">유료 배송비를 선택하면 부담 예산을 함께 지정해야 합니다. 무료(0원)는 예산 지정 없이 확인할 수 있습니다.</p>}
    {card.requireBudget && choice !== 'free' && <label className="ship-budget">부담 예산
      <select aria-label={`${label} 부담 예산`} value={card.budgets.some(entry => entry.id === budget) ? budget : ''}
        onChange={event => { setBudget(event.target.value); setError(''); }}>
        <option value="">부담 예산 선택</option>
        {card.budgets.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
      </select>
    </label>}
    <button type="button" className="ship-primary" aria-label={`${label} 선택한 배송비 확인`} onClick={submit}>선택한 배송비 확인</button>
    {error && <p className="ship-error" role="alert">{error}</p>}
  </div>;
}

type Act = (text: string, onClick: () => void, extra?: { primary?: boolean; expanded?: boolean }) => React.ReactNode;

/** 가져오거나 직접 만든 묶음의 확인 전 상태. 내용이 바뀌면 key가 바뀌어 선택이 초기화된다. */
function PendingGroup({ card, label, act, confirm, choose }: {
  card: ShippingCard; label: string; act: Act;
  /** 제안값 한 번에 확인. 실패는 카드가 알린다. */
  confirm: (fee: number, budgetId: string | null) => void;
  /** 선택해서 확인. 실패는 선택 양식이 알린다. */
  choose: (fee: number, budgetId: string | null) => Result;
}) {
  const [different, setDifferent] = useState(false);
  const cartValue = card.expectedFee ?? card.displayedFee;
  if (card.reason === 'confirm' && card.suggestedFee !== null) {
    const fee = card.suggestedFee;
    return <>
      <div className="ship-actions">
        {act(fee === 0 ? '무료배송이 맞아요' : `${won(fee)}이 맞아요`, () => {
          const checked = validateConfirmation(String(fee), '', card.budgets, card.requireBudget);
          if (checked.ok) confirm(checked.fee, checked.budgetId); else setDifferent(true);
        }, { primary: true })}
        {act('달라요', () => setDifferent(value => !value), { expanded: different })}
      </div>
      {different && <ChoiceForm card={card} label={label} value={null} offerFree={fee !== 0} onConfirm={choose} />}
    </>;
  }
  const value = card.suggestedFee !== null && cartValue !== null && cartValue > 0 ? cartValue : null;
  return <ChoiceForm card={card} label={label} value={value} offerFree onConfirm={choose} />;
}

function Card({ card, index, onCreated, onRemoved, ...actions }: ShippingActions & {
  card: ShippingCard; index: number; onCreated: (groupId: string) => void; onRemoved: () => void;
}) {
  const ref = useRef<HTMLElement>(null);
  const headingId = useId();
  const [error, setError] = useState('');
  const [done, setDone] = useState(0);
  // 누른 버튼이 사라지므로 처리한 카드로 초점을 옮긴다.
  useEffect(() => { if (done) ref.current?.focus(); }, [done]);
  const label = `배송비 ${index} · ${shopNames[card.shop]} · ${card.seller ?? '판매업체 미확인'}`;
  const finish = () => { setError(''); setDone(count => count + 1); };
  const handle = (result: Result) => { if (result.ok) finish(); else setError(result.message); return result; };
  const create = (itemIds: readonly string[]) => {
    const result = actions.onCreate(itemIds);
    if (!result.ok) { setError(result.message); return; }
    setError('');
    onCreated(result.groupId);
  };
  const act: Act = (text, onClick, extra = {}) => <button type="button" className={extra.primary ? 'ship-primary' : undefined}
    aria-label={`${label} ${text}`} aria-expanded={extra.expanded} onClick={onClick}>{text}</button>;
  const unconfirmed = card.itemIds.filter(id => !card.confirmedItemIds.includes(id));
  const chip = card.status === 'confirmed' ? '✓ 확인함' : card.status === 'deferred' ? '→ 담당자에게 맡김' : '▲ 확인 전';

  return <article ref={ref} className="ship-card" tabIndex={-1} aria-labelledby={headingId} data-shipping-card={card.key}
    data-shipping-state={card.status} data-need-focus={card.status === 'pending' ? 'shipping' : undefined}>
    <div className="ship-card-head"><h3 id={headingId}>{label}</h3><span className="inline-chip" data-attention={card.status !== 'confirmed'}>{chip}</span></div>
    <p className="ship-items">품목 {card.itemIds.length}개: {card.itemNames.join(', ')}</p>
    <Evidence card={card} />

    {card.status === 'confirmed' && <>
      <p className="ship-done">✓ 직접 확인함 · {won(card.confirmedFee ?? 0)}</p>
      {card.confirmedBudgetName && <p>부담 예산 {card.confirmedBudgetName}</p>}
      {card.groupId !== null && <div className="ship-actions">{act('다시 확인하기', () => { actions.onClear(card.groupId as string); finish(); })}</div>}
    </>}

    {card.status === 'pending' && card.reason !== null && <>
      <p className="ship-reason">{reasonText(card, card.reason)}</p>
      {card.kind === 'group' && <PendingGroup key={JSON.stringify([card.reason, card.suggestedFee, card.itemIds, card.budgets, card.requireBudget])}
        card={card} label={label} act={act} confirm={(fee, budgetId) => { handle(actions.onConfirm(card.groupId as string, fee, budgetId)); }}
        choose={(fee, budgetId) => {
          const result = actions.onConfirm(card.groupId as string, fee, budgetId);
          if (result.ok) finish();
          return result;
        }} />}
      {card.kind === 'free' && <div className="ship-actions">
        {act('무료배송이 맞아요', () => handle(actions.onFree(unconfirmed, true)), { primary: true })}
        {act('달라요', () => create(unconfirmed))}
      </div>}
      {card.kind === 'none' && (card.canCreate
        ? <div className="ship-actions">
          {act('배송비 직접 입력', () => create(card.itemIds))}
          {card.peerIds.length > 1 && act(`같은 업체 ${card.peerIds.length}개 묶어 입력`, () => create(card.peerIds))}
        </div>
        : <p>수량을 나눈 품목이나 배송 그룹이 없어진 품목은 배송비를 직접 입력할 수 없어요. 분할한 품목은 분할을 해제하고 배송비를 먼저 입력해 주세요.</p>)}
      <div className="ship-actions">{act('잘 모르겠어요. 담당자에게 맡길게요', () => handle(actions.onDefer(card.pendingKeys)))}</div>
    </>}

    {card.deferredKeys.length > 0 && <>
      <p className="ship-deferred">{card.status === 'pending' ? `맡긴 품목 ${card.deferredKeys.length}개 · ` : ''}담당자 확인 요청 · 메시지에 '{card.messageHasValue ? '확인 전' : '미확인'}'으로 표시돼요.</p>
      <div className="ship-actions">{act('직접 확인할게요', () => { actions.onResume(card.deferredKeys); finish(); })}</div>
    </>}

    {card.confirmedItemIds.length > 0 && <>
      {card.status !== 'confirmed' && <p>확인한 품목 {card.confirmedItemIds.length}개</p>}
      <div className="ship-actions">{act('확인 해제', () => handle(actions.onFree(card.confirmedItemIds, false)))}</div>
    </>}

    {card.manual && <div className="ship-actions">{act('직접 입력 배송 그룹 해제', () => { actions.onRemove(card.groupId as string); onRemoved(); })}</div>}
    {error && <p className="ship-error" role="alert">{error}</p>}
  </article>;
}

/** 배송비 확인. 판매업체 묶음마다 근거를 보여 주고 담는 사람이 확인하거나 담당자에게 맡긴다. */
export function ShippingControls({ cards, ...actions }: ShippingActions & { cards: readonly ShippingCard[] }) {
  const headingId = useId();
  const section = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  useEffect(() => {
    if (focusKey === null) return;
    [...(section.current?.querySelectorAll<HTMLElement>('[data-shipping-card]') ?? [])]
      .find(element => element.dataset.shippingCard === focusKey)?.focus();
    setFocusKey(null);
  }, [focusKey]);
  const count = (status: ShippingCard['status']) => cards.filter(card => card.status === status).length;
  return <section ref={section} className="panel ship-check" id="shipping-check" aria-labelledby={headingId}>
    <div className="section-kicker">확인</div>
    <h2 ref={heading} id={headingId} tabIndex={-1}>배송비 확인</h2>
    <p><strong>직접 배송비를 적고 싶을 때만 확인하세요.</strong> 예산을 먼저 정한 뒤 판매업체 묶음마다 확인하며, 확인한 뒤 예산이나 담은 품목을 바꾸면 다시 확인해야 해요.</p>
    {cards.length === 0 ? <p>확인할 배송비가 없습니다.</p> : <>
      <p className="ship-count" data-state={count('pending') ? 'todo' : 'done'}>{count('pending') ? '▲' : '✓'} 확인 전 {count('pending')}곳 · 담당자에게 맡김 {count('deferred')}곳 · 직접 확인 {count('confirmed')}곳</p>
      {cards.map((card, index) => <Card key={card.key} card={card} index={index + 1} onCreated={setFocusKey}
        onRemoved={() => heading.current?.focus()} {...actions} />)}
    </>}
  </section>;
}
