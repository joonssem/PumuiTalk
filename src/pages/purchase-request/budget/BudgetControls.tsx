import React, { useEffect, useId, useRef, useState } from 'react';
import type { PurchaseItem } from '../../../parsers/types.ts';
import { compareConfirmedAmounts, validateSplit } from './split-validation.ts';
import { splitSourceAmount } from '../../../domain/budget/index.ts';
import './budget.css';

export type BudgetChoice = { id: string | null; name: string };
export type SplitAllocation = { budget: BudgetChoice; quantity: number; confirmedAmount?: number };
export type SplitResult = { ok: true } | { ok: false; message: string; needsConfirmation?: true };
export type BudgetControlsProps = {
  items: readonly PurchaseItem[];
  recentBudgets: readonly BudgetChoice[];
  favoriteBudgets: readonly BudgetChoice[];
  onAssignBudget: (itemIds: readonly string[], budget: BudgetChoice) => { ok: true } | { ok: false; message: string };
  onSplitItem: (itemId: string, allocations: readonly SplitAllocation[]) => SplitResult;
  onClearSplit: (parentItemId: string) => void;
  /** true이면 일괄 지정 바를 그리지 않는다(바를 구매 목록 위에 따로 둘 때). */
  hideBulk?: boolean;
};
type Row = { key: string; budget: BudgetChoice; quantity: string; amount: string };
let rowSequence = 0;
const newRow = (): Row => ({ key: `row-${++rowSequence}`, budget: { id: null, name: '' }, quantity: '', amount: '' });
const numberOrNull = (s: string): number | null => /^\d+$/.test(s) && Number.isSafeInteger(Number(s)) ? Number(s) : null;
const COMPACT_LIMIT = 4;
const sameChoice = (a: BudgetChoice, b: BudgetChoice) => a.id !== null && b.id !== null ? a.id === b.id : a.name === b.name;

function BudgetPicker({ value, onChange, recent, favorites, label }: { value: BudgetChoice; onChange: (value: BudgetChoice) => void; recent: readonly BudgetChoice[]; favorites: readonly BudgetChoice[]; label: string }) {
  const id = useId();
  return <div className="budget-picker"><label htmlFor={id}>{label}</label><input id={id} value={value.name} placeholder="예산명을 입력하세요" onChange={e => onChange({ id: null, name: e.target.value })} />
    {([['즐겨찾기', favorites], ['최근 사용', recent]] as const).map(([title, choices]) => <div className="budget-choices" key={title}><span>{title}</span>{choices.length ? choices.map((choice, i) => <button type="button" key={`${choice.id ?? choice.name}-${i}`} aria-label={`${choice.name} · ${label} ${title}`} aria-pressed={value.id !== null ? value.id === choice.id : value.name === choice.name} onClick={() => onChange(choice)}>{choice.name}</button>) : <small>없음</small>}</div>)}
  </div>;
}

function compactChoices(favorites: readonly BudgetChoice[], recent: readonly BudgetChoice[]) {
  const picked: { choice: BudgetChoice; favorite: boolean }[] = [];
  for (const [list, favorite] of [[favorites, true], [recent, false]] as const) {
    let count = 0;
    for (const choice of list) {
      if (count >= COMPACT_LIMIT || !choice.name.trim()) continue;
      if (picked.some(entry => sameChoice(entry.choice, choice))) continue;
      picked.push({ choice, favorite });
      count += 1;
    }
  }
  return picked;
}

/** 선택한 품목에 예산을 한 번에 지정하는 바. 선택 품목이 없으면 그리지 않는다. */
export function BudgetBulkBar({ items, recentBudgets, favoriteBudgets, onAssignBudget }: Pick<BudgetControlsProps, 'items' | 'recentBudgets' | 'favoriteBudgets' | 'onAssignBudget'>) {
  const inputId = useId();
  const [choice, setChoice] = useState<BudgetChoice>({ id: null, name: '' });
  const [message, setMessage] = useState('');
  const selected = items.filter(item => item.selected);
  const overwriteCount = selected.filter(item => item.budgetName && item.budgetName.trim()).length;
  const choices = compactChoices(favoriteBudgets, recentBudgets);
  const name = choice.name.trim();
  useEffect(() => setMessage(''), [selected.length]);
  if (!selected.length) return null;
  const assign = () => {
    if (!name) return;
    const result = onAssignBudget(selected.map(item => item.id), { ...choice, name });
    setMessage(result.ok ? `선택한 ${selected.length}개 품목에 '${name}' 예산을 지정했습니다.` : result.message);
  };
  return <section className="budget-bulk-bar" aria-label="선택 품목 일괄 예산 지정">
    <strong className="budget-bulk-count">선택 {selected.length}개</strong>
    <div className="budget-bulk-field"><label htmlFor={inputId}>일괄 예산명</label><input id={inputId} value={choice.name} placeholder="예산명 입력 또는 선택" onChange={e => { setChoice({ id: null, name: e.target.value }); setMessage(''); }}
      onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) { e.preventDefault(); assign(); } }} /></div>
    <div className="budget-bulk-choices" role="group" aria-label="즐겨찾기와 최근 예산">
      {choices.length
        ? choices.map(({ choice: option, favorite }, i) => <button type="button" key={`${option.id ?? option.name}-${i}`} className="budget-chip" aria-label={`${favorite ? '즐겨찾기' : '최근 사용'} 예산 ${option.name}`} aria-pressed={sameChoice(choice, option)} onClick={() => { setChoice(option); setMessage(''); }}>{favorite && <span aria-hidden="true">★ </span>}{option.name}</button>)
        : <small>저장된 예산이 없습니다</small>}
    </div>
    <button type="button" className="budget-primary" disabled={!name} onClick={assign}>선택 {selected.length}개에 지정</button>
    {overwriteCount > 0 && <p className="budget-bulk-note">이미 예산이 지정된 {overwriteCount}개도 바뀝니다.</p>}
    <p className="budget-bulk-status" role="status">{message}</p>
  </section>;
}

export function SplitEditor({ item, onSplitItem, recentBudgets = [], favoriteBudgets = [] }: { item: PurchaseItem; onSplitItem: BudgetControlsProps['onSplitItem']; recentBudgets?: readonly BudgetChoice[]; favoriteBudgets?: readonly BudgetChoice[] }) {
  const [rows, setRows] = useState<Row[]>(() => [newRow(), newRow()]);
  const [confirmation, setConfirmation] = useState(false);
  const [serverError, setServerError] = useState('');
  const [done, setDone] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [focusRequest, setFocusRequest] = useState<{ target: 'error' | 'amount' | 'add' } | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const listId = `${useId()}-budgets`;
  useEffect(() => {
    if (!focusRequest) return;
    const ref = { error: errorRef, amount: amountRef, add: addRef }[focusRequest.target];
    ref.current?.focus();
  }, [focusRequest]);
  const validation = validateSplit(item.quantity, rows.map(row => ({ budgetName: row.budget.name, quantity: row.quantity })));
  const originalAmount = splitSourceAmount(item);
  const amountCheck = confirmation ? compareConfirmedAmounts(originalAmount, rows.map(row => numberOrNull(row.amount))) : null;
  const errors = attempted ? [...validation.errors, ...(amountCheck?.error ? [amountCheck.error] : [])] : [];
  const change = (key: string, changes: Partial<Row>) => { setRows(prev => prev.map(row => row.key === key ? { ...row, ...changes } : row)); setServerError(''); setDone(false); };
  const submit = () => {
    setAttempted(true);
    setDone(false);
    setServerError('');
    if (!validation.valid || amountCheck?.error) {
      setFocusRequest({ target: 'error' });
      return;
    }
    const result = onSplitItem(item.id, rows.map(row => ({ budget: { ...row.budget, name: row.budget.name.trim() }, quantity: Number(row.quantity), ...(confirmation ? { confirmedAmount: numberOrNull(row.amount)! } : {}) })));
    if (result.ok) { setServerError(''); setDone(true); }
    else {
      setServerError(result.message);
      if (result.needsConfirmation) {
        setConfirmation(true);
        setAttempted(false);
      }
      setFocusRequest({ target: result.needsConfirmation ? 'amount' : 'error' });
    }
  };
  const choiceList = [...favoriteBudgets, ...recentBudgets];
  const rowErrors = rows.map(row => ({
    budget: attempted && !row.budget.name.trim(),
    quantity: attempted && !(/^\d+$/.test(row.quantity) && Number.isSafeInteger(Number(row.quantity)) && Number(row.quantity) > 0),
    amount: attempted && confirmation && numberOrNull(row.amount) === null,
  }));
  const remaining = item.quantity !== null && validation.total !== null ? item.quantity - validation.total : null;
  const money = (n: number | null, empty: string) => n === null ? empty : `${n.toLocaleString('ko-KR')}원`;
  const sumClass = (ok: boolean | null) => `budget-sum-cell${ok === null ? '' : ok ? ' good' : ' bad'}`;
  if (originalAmount === null) return <div className="budget-split"><p>원본 상품금액이 미확인입니다. <a href="#purchase-items">구매 목록</a>에서 먼저 수량과 단가를 입력해 주세요.</p></div>;

  return <div className="budget-split"><p className="budget-split-rule">분할해도 품목 전체의 상품 합계는 바뀌지 않습니다. 금액이 다르면 먼저 단가·수량을 수정하세요.</p>
    {confirmation && <p className="budget-split-confirm">금액을 자동으로 나눌 수 없어 각 행의 확인한 상품금액을 입력해야 합니다. 장바구니에 표시된 금액을 입력해 주세요.</p>}
    <datalist id={listId}>{choiceList.map((choice, i) => <option key={`${choice.id ?? choice.name}-${i}`} value={choice.name} />)}</datalist>
    <table className="budget-split-table"><caption className="sr-only">{item.productName} 분할 입력</caption>
      <thead><tr><th scope="col"><span className="sr-only">번호</span></th><th scope="col">예산</th><th scope="col">수량</th>{confirmation && <th scope="col">확인한 상품금액 (원)</th>}<th scope="col"><span className="sr-only">삭제</span></th></tr></thead>
      <tbody>{rows.map((row, index) => {
        const base = `${item.productName} 분할 ${index + 1}`;
        const errId = `${listId}-${row.key}`;
        const err = rowErrors[index];
        return <tr key={row.key}>
          <td className="budget-row-no"><span aria-hidden="true">{index + 1}</span></td>
          <td data-label="예산"><input aria-label={`${base} 예산명`} list={listId} placeholder="예산명 입력 또는 선택" value={row.budget.name} aria-invalid={err.budget || undefined} aria-describedby={err.budget ? `${errId}-b` : undefined}
            onChange={e => { const v = e.target.value; const match = choiceList.find(c => c.name === v); change(row.key, { budget: { id: match?.id ?? null, name: v } }); }} />{err.budget && <span className="budget-hint" id={`${errId}-b`}>예산명을 입력해 주세요</span>}</td>
          <td data-label="수량"><input aria-label={`${base} 수량`} type="number" min="1" step="1" inputMode="numeric" value={row.quantity} aria-invalid={err.quantity || undefined} aria-describedby={err.quantity ? `${errId}-q` : undefined} onChange={e => change(row.key, { quantity: e.target.value })} />{err.quantity && <span className="budget-hint" id={`${errId}-q`}>1 이상의 정수</span>}</td>
          {confirmation && <td data-label="확인한 상품금액 (원)"><input ref={index === 0 ? amountRef : undefined} aria-label={`${base} 확인한 상품금액 (원)`} type="number" min="0" step="1" inputMode="numeric" value={row.amount} aria-invalid={err.amount || undefined} aria-describedby={err.amount ? `${errId}-a` : undefined} onChange={e => change(row.key, { amount: e.target.value })} />{err.amount && <span className="budget-hint" id={`${errId}-a`}>0 이상의 정수</span>}</td>}
          <td className="budget-row-del"><button type="button" className="budget-row-delete" aria-label={`${base} 행 삭제`} onClick={() => { setRows(prev => prev.filter(r => r.key !== row.key)); setServerError(''); setDone(false); setFocusRequest({ target: 'add' }); }}>삭제</button></td>
        </tr>;
      })}</tbody></table>
    <button ref={addRef} type="button" className="budget-secondary" aria-label={`${item.productName} 분할 행 추가`} onClick={() => { setRows(prev => [...prev, newRow()]); setServerError(''); setDone(false); }}>+ 분할 행 추가</button>
    <div className="budget-sum" role="group" aria-label={`${item.productName} 분할 합계`}>
      <div className={sumClass(validation.total === null || item.quantity === null ? null : validation.total === item.quantity)}><small>분할 수량 합계 / 원래 수량</small><strong>{validation.total === null ? '미확인' : validation.total} / {item.quantity === null ? '미확인' : `${item.quantity}개`}</strong></div>
      <div className={sumClass(remaining === null ? null : remaining === 0)}><small>남은 수량</small><strong>{remaining === null ? '미확인' : `${remaining}개`}</strong></div>
      {amountCheck && <div className={sumClass(amountCheck.total === null ? null : !amountCheck.error)}><small>배정 금액 합계 / 원본 상품금액</small><strong>{money(amountCheck.total, '미입력')} / {money(originalAmount, '미확인')}</strong></div>}
    </div>
    {(errors.length > 0 || serverError) && <div ref={errorRef} tabIndex={-1}>
      {errors.length > 0 && <ul className="budget-errors">{errors.map(error => <li key={error}>{error}</li>)}</ul>}
      {serverError && <p className="budget-error" role="alert">{serverError}</p>}
    </div>}
    {done && <p role="status">분할을 적용했습니다.</p>}
    <div className="budget-split-actions"><button type="button" className="budget-primary" aria-label={`${item.productName} ${confirmation ? '금액 확인 후 분할' : '수량 분할 적용'}`} onClick={submit}>{confirmation ? '금액 확인 후 분할' : '수량 분할 적용'}</button></div>
  </div>;
}

function ItemBudget({ item, recentBudgets, favoriteBudgets, onAssignBudget, onSplitItem, onClearSplit }: { item: PurchaseItem } & Omit<BudgetControlsProps, 'items' | 'hideBulk'>) {
  const [choice, setChoice] = useState<BudgetChoice>({ id: item.budgetId, name: item.budgetName ?? '' });
  const [open, setOpen] = useState(false);
  useEffect(() => setChoice({ id: item.budgetId, name: item.budgetName ?? '' }), [item.budgetId, item.budgetName]);
  const splitParent = item.parentItemId;
  return <article className="budget-item"><div className="budget-item-head"><strong>{item.productName}</strong><span>{item.selected ? '선택됨' : '선택 안 됨'} · 수량 {item.quantity ?? '미확인'}</span></div>
    <BudgetPicker label={`${item.productName} 예산명`} value={choice} onChange={setChoice} recent={recentBudgets} favorites={favoriteBudgets} />
    <div className="budget-actions"><button type="button" className="budget-secondary" aria-label={`${item.productName} 이 품목에 지정`} disabled={!choice.name.trim()} onClick={() => onAssignBudget([item.id], { ...choice, name: choice.name.trim() })}>이 품목에 지정</button>
      {splitParent ? <button type="button" className="budget-secondary" aria-label={`${item.productName} 분할 해제`} onClick={() => onClearSplit(splitParent)}>분할 해제</button> : <button type="button" className="budget-secondary" aria-label={`${item.productName} ${open ? '분할 닫기' : '수량 분할'}`} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? '분할 닫기' : '수량 분할'}</button>}</div>
    {open && !splitParent && <SplitEditor item={item} onSplitItem={onSplitItem} recentBudgets={recentBudgets} favoriteBudgets={favoriteBudgets} />}
  </article>;
}

export function BudgetControls({ items, recentBudgets, favoriteBudgets, onAssignBudget, onSplitItem, onClearSplit, hideBulk = false }: BudgetControlsProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const splitAndFocus: BudgetControlsProps['onSplitItem'] = (itemId, allocations) => {
    const result = onSplitItem(itemId, allocations);
    if (result.ok) headingRef.current?.focus();
    return result;
  };
  const clearAndFocus: BudgetControlsProps['onClearSplit'] = parentId => {
    onClearSplit(parentId);
    headingRef.current?.focus();
  };
  const selectedCount = items.filter(item => item.selected).length;
  return <section className="budget-panel" aria-labelledby="budget-heading"><div className="budget-heading"><div><p>예산 배정</p><h2 id="budget-heading" tabIndex={-1} ref={headingRef}>품목별 예산 정리</h2></div><span>선택 {selectedCount}개</span></div>
    <p className="budget-description">예산을 입력하거나 선택해 품목에 지정하세요. 같은 품목을 여러 예산으로 나눌 수도 있습니다.</p>
    {!hideBulk && <BudgetBulkBar items={items} recentBudgets={recentBudgets} favoriteBudgets={favoriteBudgets} onAssignBudget={onAssignBudget} />}
    {items.length ? <div className="budget-items">{items.map(item => <ItemBudget key={item.id} item={item} recentBudgets={recentBudgets} favoriteBudgets={favoriteBudgets} onAssignBudget={onAssignBudget} onSplitItem={splitAndFocus} onClearSplit={clearAndFocus} />)}</div> : <p className="budget-empty">예산을 배정할 품목이 없습니다.</p>}
  </section>;
}
