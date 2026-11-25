import React, { useEffect, useId, useRef, useState } from 'react';
import type { PurchaseItem, ShippingGroup } from '../../../parsers/types.ts';
import { isManualShippingGroup } from '../../../domain/shipping/index.ts';
import type { ShippingReview } from '../../../domain/shipping/index.ts';
import { SplitEditor } from '../budget/BudgetControls.tsx';
import type { BudgetChoice, BudgetControlsProps } from '../budget/BudgetControls.tsx';
import { ShippingControls } from '../shipping/ShippingControls.tsx';
import { noFeeReasonText, pendingReasonText, sameSellerUngrouped } from './inline-state.ts';
import type { ShippingState, StepInfo, SummaryRow } from './inline-state.ts';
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
  return <div className="inline-budget">
    <div className="inline-field">
      <label htmlFor={id}>예산</label>
      <input id={id} aria-label={`${item.productName} 예산`} list={listId} value={text} placeholder="예산명 입력 또는 선택"
        data-need-focus={item.budgetId === null && !split ? 'budget' : undefined}
        onChange={event => setText(event.target.value)} onBlur={commit}
        onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); commit(); } }} />
      <datalist id={listId}>{choices.map((choice, index) => <option key={`${choice.id ?? choice.name}-${index}`} value={choice.name} />)}</datalist>
    </div>
    {split
      ? <button type="button" className="text-button" aria-label={`${item.productName} 분할 해제`} onClick={() => onClearSplit(item.parentItemId as string)}>분할 해제</button>
      : <button type="button" className="text-button" aria-expanded={open} aria-label={`${item.productName} 수량 분할`} onClick={() => setOpen(value => !value)}>{open ? '분할 닫기' : '수량 분할'}</button>}
    {open && !split && <div className="inline-split">
      <SplitEditor item={item} onSplitItem={onSplitItem} recentBudgets={recentBudgets} favoriteBudgets={favoriteBudgets} />
    </div>}
  </div>;
}

type CreateResult = { ok: true; groupId: string } | { ok: false; message: string };
type ConfirmResult = { ok: true } | { ok: false; message: string };

const won = (value: number) => `${value.toLocaleString('ko-KR')}원`;

/**
 * 품목 카드 안 배송비. 장바구니 표시값으로 자동 입력된 곳은 한 줄로만 보여 주고,
 * 사용자가 입력해야 하는 곳(pending)만 강조한다. 사용자가 확정한 값은 항상 자동 값보다 우선한다.
 */
export function InlineShipping({ item, items, groups, rawGroups, review, state, onCreate, onRemove, onConfirm, onClear }: {
  item: PurchaseItem;
  items: readonly PurchaseItem[];
  /** 확정이 반영된 그룹(자동 확정 포함). 상태 표시에 쓴다. */
  groups: readonly ShippingGroup[];
  /** 확정이 반영되지 않은 원래 그룹. 수정 입력 카드에 쓴다. */
  rawGroups: readonly ShippingGroup[];
  review: ShippingReview;
  state: ShippingState;
  onCreate: (itemIds: readonly string[]) => CreateResult;
  onRemove: (groupId: string) => void;
  onConfirm: (groupId: string, fee: number, budgetId: string | null) => ConfirmResult;
  /** 사용자 확정 기록을 지워 자동 값으로 되돌린다. */
  onClear: (groupId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const focusFee = useRef(false);
  useEffect(() => {
    if (open && focusFee.current) {
      focusFee.current = false;
      box.current?.querySelector<HTMLInputElement>('input')?.focus();
    }
  }, [open]);
  const group = item.shippingGroupId === null ? undefined : groups.find(entry => entry.id === item.shippingGroupId);
  const rawGroup = item.shippingGroupId === null ? undefined : rawGroups.find(entry => entry.id === item.shippingGroupId);
  const groupReview = group ? review.groups.find(entry => entry.groupId === group.id) : undefined;

  const create = (itemIds: readonly string[]) => {
    const result = onCreate(itemIds);
    if (!result.ok) { setError(result.message); return; }
    setError('');
    focusFee.current = true;
    setOpen(true);
  };

  if (!group || !rawGroup) {
    if (item.shippingGroupId !== null) return <div className="inline-shipping"><p className="inline-note">배송 그룹을 찾을 수 없어 배송비를 입력할 수 없습니다.</p></div>;
    if (state.autoFreeItems.has(item.id)) {
      return <div className="inline-shipping">
        <div className="inline-shipping-row"><span className="inline-chip">✓ 장바구니 표시 무료배송 · 자동 0원</span>
          <button type="button" className="text-button" data-shipping-key={item.id} aria-label={`${item.productName} 배송비 수정`} onClick={() => create([item.id])}>수정</button></div>
        {error && <p className="inline-error" role="alert">{error}</p>}
      </div>;
    }
    if (item.parentItemId !== null) {
      return <div className="inline-shipping"><p className="inline-note" data-need-focus="shipping" data-shipping-key={item.id} tabIndex={-1}>수량 분할된 품목은 배송비를 따로 입력할 수 없습니다. 분할을 해제하고 배송비를 먼저 입력한 뒤 다시 나눠 주세요.</p></div>;
    }
    const peers = sameSellerUngrouped(items, item);
    return <div className="inline-shipping">
      <div className="inline-shipping-row"><span className="inline-chip" data-attention="true">▲ {pendingReasonText['no-shipping-info']}</span>
        <button type="button" className="text-button" data-shipping-key={item.id} data-need-focus="shipping"
          aria-label={peers.length > 1 ? `${item.productName} 이 품목만 배송비 입력` : `${item.productName} 배송비 입력`}
          onClick={() => create([item.id])}>{peers.length > 1 ? '이 품목만 배송비 입력' : '배송비 입력'}</button>
        {peers.length > 1 && <button type="button" className="text-button" aria-label={`${item.productName} 같은 업체 ${peers.length}개 묶어 배송비 입력`}
          onClick={() => create(peers.map(peer => peer.id))}>같은 업체 {peers.length}개 묶어 배송비 입력</button>}
      </div>
      {error && <p className="inline-error" role="alert">{error}</p>}
    </div>;
  }

  const reason = state.pendingByGroup.get(group.id);
  const confirmed = groupReview?.status === 'confirmed';
  const auto = confirmed && state.autoGroups.has(group.id) && !state.userGroups.has(group.id);
  const user = confirmed && state.userGroups.has(group.id);
  const fee = groupReview?.confirmedFee;
  const manual = isManualShippingGroup(group);
  let chip = '▲ 배송비 확인 필요';
  if (auto) chip = fee === 0 ? '✓ 장바구니 표시 무료배송 · 자동 0원' : `✓ 장바구니 표시 ${won(fee ?? 0)} 자동 입력`;
  else if (user) chip = `✓ 배송비 확정 ${won(fee ?? 0)}`;
  else if (reason) chip = `▲ ${reason === 'no-fee' ? noFeeReasonText(rawGroup) : pendingReasonText[reason]}`;
  const needsInput = !confirmed;
  return <div className="inline-shipping">
    <div className="inline-shipping-row">
      <span className="inline-chip" data-attention={needsInput}>{chip}</span>
      <button type="button" className="text-button" aria-expanded={open} aria-label={`${item.productName} 배송비 ${needsInput ? '입력' : '수정'}`}
        data-shipping-key={group.id} data-need-focus={needsInput ? 'shipping' : undefined}
        onClick={() => { focusFee.current = !open; setOpen(value => !value); }}>{open ? '배송비 닫기' : needsInput ? '배송비 입력' : '수정'}</button>
      {user && !manual && <button type="button" className="text-button" aria-label={`${item.productName} 배송비를 자동 값으로 되돌리기`}
        onClick={() => { setOpen(false); onClear(group.id); }}>자동 값으로 되돌리기</button>}
      {manual && <button type="button" className="text-button danger" aria-label={`${item.productName} 직접 입력 배송 그룹 해제`}
        onClick={() => { setOpen(false); onRemove(group.id); }}>직접 입력 배송 그룹 해제</button>}
      {group.itemIds.length > 1 && <span className="inline-note">{group.itemIds.length}개 품목 묶음</span>}
    </div>
    {open && <div ref={box} className="inline-shipping-body">
      <ShippingControls inline groups={[rawGroup]} items={items} onConfirm={onConfirm} onClear={onClear} />
    </div>}
  </div>;
}

/** 목록 위에서 입력이 필요한 항목 수를 알려 주고 다음 칸으로 이동시킨다. */
export function InputProgress({ budgetCount, shippingCount }: { budgetCount: number; shippingCount: number }) {
  const [message, setMessage] = useState('');
  const total = budgetCount + shippingCount;
  const next = () => {
    const target = document.querySelector<HTMLElement>('#purchase-items [data-need-focus]');
    if (!target) { setMessage('이동할 입력 칸이 없습니다.'); return; }
    target.scrollIntoView({ block: 'center' });
    target.focus();
    const label = target.getAttribute('aria-label') ?? target.textContent?.trim().slice(0, 30) ?? '입력 칸';
    setMessage(`다음 입력 칸: ${label}`);
  };
  return <section className="input-progress" aria-label="입력 필요 항목 요약">
    {total === 0
      ? <strong>입력이 모두 끝났습니다</strong>
      : <><strong>입력 필요 {total}건</strong>
        <span>예산 미지정 {budgetCount}개 · 배송비 입력 필요 {shippingCount}곳</span>
        <button type="button" className="secondary" onClick={next}>다음 입력 필요 항목으로</button></>}
    <p className="input-progress-status" role="status">{message}</p>
  </section>;
}

const summaryMark: Record<SummaryRow['status'], string> = { auto: '✓', confirmed: '✓', 'needs-input': '▲', 'needs-budget': '▲', stale: '▲' };

/** 담아둔 품목의 배송비를 업체·그룹 단위로 한눈에 보여 준다. 표시값과 확정값을 문구로 구분한다. */
export function ShippingSummary({ rows }: { rows: readonly SummaryRow[] }) {
  const headingId = useId();
  const jump = (key: string) => {
    const target = document.querySelector<HTMLElement>(`#purchase-items [data-shipping-key="${key}"]`);
    if (!target) return;
    target.scrollIntoView({ block: 'center' });
    target.focus();
  };
  if (rows.length === 0) return null;
  const open = rows.filter(row => row.status !== 'confirmed' && row.status !== 'auto').length;
  return <section className="ship-summary" aria-labelledby={headingId}>
    <h3 id={headingId}>배송비 한눈에 보기 <span className="ship-summary-count">{open > 0 ? `입력 필요 ${open}곳` : '모두 입력됨'}</span></h3>
    <table>
      <caption className="sr-only">선택한 품목의 업체별 배송비 상태</caption>
      <thead><tr><th scope="col">업체</th><th scope="col">품목</th><th scope="col">장바구니 표시</th><th scope="col">확인 상태</th><th scope="col"><span className="sr-only">이동</span></th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.key} data-status={row.status}>
        <td data-l="업체"><strong>{row.seller ?? '판매업체 미확인'}</strong><span className="ship-summary-sub">{row.shopName}</span></td>
        <td data-l="품목">{row.itemCount}개</td>
        <td data-l="장바구니 표시">{row.display}</td>
        <td data-l="확인 상태"><span className="inline-chip" data-attention={row.status !== 'confirmed' && row.status !== 'auto'}>{summaryMark[row.status]} {row.statusText}</span></td>
        <td className="ship-summary-go"><button type="button" className="text-button" aria-label={`${row.seller ?? '판매업체 미확인'} 배송비 입력으로 이동`} onClick={() => jump(row.key)}>{row.status === 'confirmed' || row.status === 'auto' ? '수정' : '입력'}</button></td>
      </tr>)}</tbody>
    </table>
  </section>;
}

const stepMark: Record<StepInfo['status'], string> = { done: '✓', current: '●', todo: '○' };
const stepTarget = (id: StepInfo['id']): string => ({
  import: '#cart-input',
  add: '#analysis-results h2, #purchase-items h2',
  budget: '#purchase-items [data-need-focus="budget"], #purchase-items h2',
  shipping: '#purchase-items [data-need-focus="shipping"], #purchase-items h2',
  copy: '#message-text',
})[id];

/** 스크롤해도 따라오는 진행 단계. 단계를 누르면 해당 위치로 이동한다. 좁은 화면에서는 현재 단계 한 줄로 접힌다. */
export function StepRail({ steps }: { steps: readonly StepInfo[] }) {
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  const currentIndex = steps.findIndex(step => step.status === 'current');
  const current = steps[currentIndex === -1 ? steps.length - 1 : currentIndex];
  const go = (id: StepInfo['id']) => {
    const target = document.querySelector<HTMLElement>(stepTarget(id));
    if (!target) return;
    target.scrollIntoView({ block: 'center' });
    target.focus();
    setExpanded(false);
  };
  return <nav className="step-rail" aria-label="진행 단계" data-expanded={expanded}>
    <button type="button" className="step-rail-toggle" aria-expanded={expanded} aria-controls={listId} onClick={() => setExpanded(value => !value)}>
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
