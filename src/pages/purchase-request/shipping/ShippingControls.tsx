import React, { useId, useState } from 'react';
import type { PurchaseItem, ShippingGroup } from '../../../parsers/types.ts';
import { shopNames } from '../model.ts';
import { budgetCandidates, validateConfirmation } from './shipping-validation.ts';

export type ShippingControlsProps = {
  groups: readonly ShippingGroup[];
  items: readonly PurchaseItem[];
  onConfirm: (groupId: string, fee: number, budgetId: string | null) => { ok: true } | { ok: false; message: string };
  onClear: (groupId: string) => void;
  /** 품목 카드 안에서 쓸 때 제목을 h3로 낮춘다. */
  inline?: boolean;
  /** 확인이 필요한 그룹의 사유 문구(그룹 id별). */
  reasons?: ReadonlyMap<string, string>;
};

const won = (fee: number | null) => fee === null ? '표시 없음' : `${fee.toLocaleString('ko-KR')}원`;

function ShippingCard({ group, items, onConfirm, onClear, index, reason }: Omit<ShippingControlsProps, 'groups' | 'reasons'> & { group: ShippingGroup; index: number; reason?: string }) {
  const [fee, setFee] = useState('');
  const [selectedBudget, setSelectedBudget] = useState('');
  const [error, setError] = useState('');
  const headingId = useId();
  const budgets = budgetCandidates(group, items);
  const hasUnassigned = items.some(item => item.selected && item.shippingGroupId === group.id && item.budgetId === null);
  const requireChoice = budgets.length > 1 || (budgets.length === 1 && hasUnassigned);
  const label = `배송 그룹 ${index} · ${shopNames[group.shop]} · ${group.seller ?? '판매처 미확인'}`;

  function confirm() {
    const checked = validateConfirmation(fee, selectedBudget, budgets, requireChoice);
    const result = checked.ok ? onConfirm(group.id, checked.fee, checked.budgetId) : checked;
    setError(result.ok ? '' : result.message);
  }

  function clear() {
    setFee('');
    setSelectedBudget('');
    setError('');
    onClear(group.id);
  }

  return <article aria-labelledby={headingId}>
    <h3 id={headingId}>{label}</h3>
    <p>참고 표시값 <strong>{won(group.displayedFee)}</strong></p>
    {group.freeShippingThreshold !== null && <p>무료 배송 기준 {won(group.freeShippingThreshold)}</p>}
    {group.confirmedFee !== null ? <>
      <p>확정 배송비 <strong>{won(group.confirmedFee)}</strong></p>
      {group.budgetId !== null && <p>부담 예산 {budgets.find(budget => budget.id === group.budgetId)?.name ?? group.budgetId}</p>}
      <button type="button" aria-label={`${label} 확정 해제`} onClick={clear}>확정 해제</button>
    </> : <>
      <p>배송비 미확인</p>
      {reason && <p><strong>▲ {reason}</strong></p>}
      <label>확인한 배송비 (원)
        <input aria-label={`${label} 확인한 배송비 (원)`} type="text" inputMode="numeric" value={fee}
          onChange={event => { setFee(event.target.value); setError(''); }} />
      </label>
      {requireChoice && <label>부담 예산
        <select aria-label={`${label} 부담 예산`} value={budgets.some(budget => budget.id === selectedBudget) ? selectedBudget : ''}
          onChange={event => { setSelectedBudget(event.target.value); setError(''); }}>
          <option value="">부담 예산 선택</option>
          {budgets.map(budget => <option key={budget.id} value={budget.id}>{budget.name}</option>)}
        </select>
      </label>}
      {!requireChoice && budgets.length === 1 && <p>부담 예산 {budgets[0].name}</p>}
      <button type="button" aria-label={`${label} 배송비 확정`} onClick={confirm}>배송비 확정</button>
      {error && <p role="alert">{error}</p>}
    </>}
  </article>;
}

export function ShippingControls({ groups, inline = false, reasons, ...props }: ShippingControlsProps) {
  const headingId = useId();
  return <section aria-labelledby={headingId}>
    {inline ? <h3 id={headingId}>배송비 확인</h3> : <h2 id={headingId}>배송비 확인</h2>}
    {groups.length === 0 ? <p>확인할 배송 그룹이 없습니다.</p> : groups.map((group, index) =>
      <ShippingCard key={JSON.stringify([group.id, group.confirmedFee, group.confirmedAt])} group={group} index={index + 1} reason={reasons?.get(group.id)} {...props} />)}
  </section>;
}
