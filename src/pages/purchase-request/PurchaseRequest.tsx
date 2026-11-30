import type React from 'react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { assignBudget, countableItems, splitItemByBudget } from '../../domain/budget/index.ts';
import type { BudgetRef } from '../../domain/budget/index.ts';
import { BudgetBulkBar, BudgetControls } from './budget/BudgetControls.tsx';
import type { BudgetChoice, SplitAllocation, SplitResult } from './budget/BudgetControls.tsx';
import type { RequestDepartment } from '../../domain/purchase/request-department.ts';
import { RequestDepartmentField } from './request-department/RequestDepartmentField.tsx';
import { findPotentialDuplicates } from '../../domain/purchase/duplicates.ts';
import { applyPriceBasis, hasCouponPrice } from '../../domain/purchase/price-basis.ts';
import type { PriceBasis } from '../../domain/purchase/price-basis.ts';
import { clearSplitWithBasis, initialPriceBasis, priceBasisNotice, switchPriceBasis } from './price-basis/price-basis-state.ts';
import { PriceBasisControl } from './price-basis/PriceBasisControl.tsx';
import { ItemTablePreview } from './item-table/ItemTablePreview.tsx';
import { DraftList } from './draft-list/DraftList.tsx';
import { emptyDraftView, revealDraft } from './draft-list/draft-list-state.ts';
import { applyShippingConfirmations, clearShippingConfirmation, clearShippingDeferral, confirmShippingFee, createManualShippingGroup, deferShipping, removeManualShippingGroup, setFreeShippingConfirmed } from '../../domain/shipping/index.ts';
import type { ShippingConfirmation, ShippingDeferral } from '../../domain/shipping/index.ts';
import { PurchaseItemStatus, PurchaseStatusSummary } from './status/PurchaseStatusSummary.tsx';
import { AmountCheck } from './status/AmountCheck.tsx';
import { requestNewDraft } from './new-request.ts';
import { ShippingControls } from './shipping/ShippingControls.tsx';
import { buildShippingCards } from './shipping/shipping-cards.ts';
import { UsageGuide } from './guide/UsageGuide.tsx';
import { ClipboardLinkCheck } from './clipboard/ClipboardLinkCheck.tsx';
import { ShopShortcuts } from './shops/ShopShortcuts.tsx';
import { revealBelowBars, watchFocusVisibility } from './focus-visibility.ts';
import { InlineBudget, InputProgress, ItemShipping, NextCheckBar, SendCheck, StepRail } from './inline/InlineSetup.tsx';
import { addButtonLabel, addNotice, partitionItems, planAdd, totalNote } from './list-state.ts';
import { draftFingerprint, hasUnsavedChanges, watchLeave } from './unsaved.ts';
import { SetAsideList } from './list/SetAsideList.tsx';
import { ImportNotes } from './list/ImportNotes.tsx';
import type { ImportNote } from './list/ImportNotes.tsx';
import { buildSteps, countPending } from './inline/inline-state.ts';
import { buildPurchaseMessage, REQUEST_ID_PATTERN } from '../../messenger/index.ts';
import { createPurchaseDraftStore, createRequestNumber } from '../../storage/purchase-draft.ts';
import { analyzeCart } from '../../parsers/index.ts';
import type { Detection, ParseResult, PurchaseItem, ShippingGroup, Shop } from '../../parsers/types.ts';
import { editItem, filterItems, selectDraftItems, shopNames, shops } from './model.ts';
import { COUPANG_PREPARATION_NOTICE } from '../../parsers/shop-support.ts';
import { restoreRemovedFocus } from './removed-focus.ts';
import { itemTodo } from './status/item-todo.ts';
import type { ItemTodo } from './status/item-todo.ts';
import { AnalysisReview, ReviewReminder, reviewAnchor, reviewLabels } from './review/AnalysisReview.tsx';
import { CopyResult } from './send/CopyResult.tsx';
import { copyNotice } from './send/send-guide.ts';
import type { CopyState } from './send/send-guide.ts';
import './highlight.css';

const draftStore = createPurchaseDraftStore(() => window.localStorage);

type Analysis = { detection: Detection; parsed: ParseResult | null; shop: Shop | null; raw: string };
/** 상품명이나 금액을 입력해야 하는 선택 품목. 구매 목록 카드의 수정 칸을 펼친다. */
const needsInput = (item: PurchaseItem) => item.selected && (!item.productName.trim() || item.calculatedAmount === null);
const won = (value: number | null) => value === null ? '확인 필요' : `${value.toLocaleString('ko-KR')}원`;
const asNumber = (value: string, min: number) => {
  if (!/^\d+$/.test(value)) return null;
  const n = Number(value); return Number.isSafeInteger(n) && n >= min ? n : null;
};

const itemAnchor = (itemId: string) => `item-card-${itemId}`;

function ShopOptions({ includePreparing = false }: { includePreparing?: boolean }) { return <>{shops.map(shop => <option key={shop} value={shop}>{shopNames[shop]}</option>)}{includePreparing && <option value="coupang" disabled>쿠팡 (분석 준비 중)</option>}</>; }

/** 구매 목록 카드 상단의 남은 항목. */
function TodoFlags({ todo }: { todo: ItemTodo }) {
  return <div className="card-flags">
    {todo.state === 'todo' && <><strong>남은 항목 {todo.todos.length}개</strong>{todo.todos.map(label => <span key={label} className="flag" data-flag="todo">▲ {label}</span>)}</>}
    {todo.state === 'done' && <span className="flag" data-flag="done">✓ 확인 완료</span>}
    {todo.state === 'off' && <span className="flag" data-flag="off">선택 안 함 · 메시지에 담기지 않아요</span>}
    {todo.deferred && <span className="flag" data-flag="deferred">→ 배송비는 담당자에게 맡김</span>}
  </div>;
}

export function ItemCard({ item, onChange, onRemove, children, todo, review = false, embedded = false, openRequest = 0 }: {
  item: PurchaseItem; onChange: (item: PurchaseItem) => void; onRemove: (origin: HTMLButtonElement | null) => void; children?: React.ReactNode;
  /** 구매 목록: 남은 항목을 카드에 표시한다. */
  todo?: ItemTodo;
  /** 담기 전 분석 결과: 파서 경고를 카드 상단에 올린다. */
  review?: boolean;
  /** 분석 결과의 펼친 줄. 선택 상자·머리글·경고 라벨은 줄이 보여 준다. */
  embedded?: boolean;
  /** 구매 목록: 값이 바뀌면 수정 칸을 연다(품목내역 표의 '고치기'). */
  openRequest?: number;
}) {
  const isSplit = item.parentItemId !== null;
  const update = (changes: Partial<PurchaseItem>) => onChange(editItem(item, changes));
  const flagged = review && !embedded && item.warnings.length > 0;
  const warnings = item.warnings.length > 0 && <ul className="item-warnings">{item.warnings.map((w, index) => <li key={index}>{w.message}</li>)}</ul>;
  // 구매 목록 카드는 요약으로 보이고 수정 칸을 접는다. 담기 전 카드는 펼쳐 둔다.
  const compact = todo !== undefined;
  const needs = compact && needsInput(item);
  const [opened, setOpened] = useState(needs);
  // 입력이 필요해 펼친 칸은 값을 채우는 동안에도 닫히지 않게 연 상태로 남긴다.
  useEffect(() => { if (needs) setOpened(true); }, [needs]);
  useEffect(() => { if (openRequest) setOpened(true); }, [openRequest]);
  const editing = !compact || opened || needs;
  const detailsId = useId();
  const name = item.productName || '상품명 없는 품목';
  const fields = <div className="fields">
    <label className="field wide">상품명<input readOnly={isSplit} value={item.productName} onChange={e => update({ productName: e.target.value })} /></label>
    <label className="field">옵션<input readOnly={isSplit} value={item.option ?? ''} placeholder="옵션 없음" onChange={e => update({ option: e.target.value || null })} /></label>
    <label className="field">수량<input type="number" min="1" step="1" readOnly={isSplit} value={item.quantity ?? ''} onChange={e => update({ quantity: asNumber(e.target.value, 1) })} /></label>
    <label className="field">단가 <span className="sub-label">원</span><input type="number" min="0" step="1" readOnly={isSplit} value={item.discountedUnitPrice ?? ''} data-need-focus={item.selected && !isSplit && item.calculatedAmount === null ? 'amount' : undefined} onChange={e => update({ discountedUnitPrice: asNumber(e.target.value, 0) })} /></label>
    <label className="field">판매처<input readOnly={isSplit} value={item.seller ?? ''} placeholder="미확인" onChange={e => update({ seller: e.target.value || null })} /></label>
  </div>;
  const foot = <div className="item-foot">{item.budgetName && <span>예산 <strong>{item.budgetName}</strong></span>}<span>계산 금액 <strong>{won(item.calculatedAmount)}</strong></span><span>{hasCouponPrice(item) ? `쿠폰 적용 전 ${won(item.displayedOriginalAmount)} · 적용 후 ${won(item.displayedPayableAmount)}` : `표시 금액 ${won(item.displayedPayableAmount)}`}</span><span>장바구니 배송비 표시 {won(item.displayedShippingFee)}</span></div>;
  return <article className={`item-card ${compact ? 'compact ' : ''}${!item.selected ? 'unselected' : ''}`} data-state={todo ? todo.state : flagged ? 'review' : undefined}
    data-parent-item-id={item.parentItemId ?? undefined}
    id={flagged ? reviewAnchor(item.id) : compact ? itemAnchor(item.id) : undefined} tabIndex={flagged || compact ? -1 : undefined}>
    {todo && <TodoFlags todo={todo} />}
    {flagged && <div className="card-flags">
      {reviewLabels(item.warnings).map(label => <span key={label} className="flag" data-flag="todo">▲ {label}</span>)}
      <span className="flag" data-flag="note">{item.selected ? '담을 품목' : '담지 않음'}</span>
      {warnings}
    </div>}
    {!embedded && <div className="item-top"><label className="check"><input type="checkbox" checked={item.selected} onChange={e => update({ selected: e.target.checked })} /><span className="sr-only">{item.productName} 선택</span></label>
      <div className="item-heading"><span className="shop-tag">{shopNames[item.shop]}</span><span className="muted">{item.seller || '판매처 미확인'}</span></div>
      {compact && !needs && <button type="button" className="item-edit" aria-expanded={editing} aria-controls={detailsId} aria-label={`${name} ${editing ? '수정 닫기' : '상품 수정'}`} onClick={() => setOpened(!editing)}>{editing ? '수정 닫기' : '상품 수정'}</button>}
      {!isSplit && <button type="button" className="text-button danger" aria-label={`${name} 삭제`} onClick={event => onRemove(event.detail === 0 ? event.currentTarget : null)}>삭제</button>}</div>}
    {compact ? <>
      <div className="item-summary"><strong className="item-name">{item.productName || '상품명 없음'}</strong>
        {item.option && <span>옵션 {item.option}</span>}
        <span>수량 {item.quantity === null ? '미확인' : `${item.quantity}${item.unit ?? '개'}`}</span>
        <span>단가 {won(item.discountedUnitPrice)}</span>
        <span>상품금액 <strong>{won(item.calculatedAmount)}</strong></span></div>
      {needs && <p className="item-edit-note">▲ 입력이 필요해 수정 칸을 펼쳤어요.</p>}
      <div id={detailsId} className={editing ? 'item-details' : undefined}>{editing && <>{fields}{foot}</>}</div>
    </> : fields}
    <AmountCheck item={item} onChange={onChange} highlight={!review} />
    {!todo && <PurchaseItemStatus item={item} />}
    {children}
    {!compact && foot}
    {!flagged && warnings}
    {embedded && !isSplit && <button type="button" className="text-button danger" aria-label={`${name} 삭제`} onClick={event => onRemove(event.detail === 0 ? event.currentTarget : null)}>삭제</button>}
  </article>;
}

export function PurchaseRequest() {
  const shellRef = useRef<HTMLDivElement>(null);
  useEffect(() => shellRef.current ? watchFocusVisibility(shellRef.current) : undefined, []);
  const [draftLoad] = useState(() => draftStore.load());
  const restored = draftLoad.status === 'loaded' ? draftLoad.draft : null;
  const [requestNumber, setRequestNumber] = useState(() => restored && REQUEST_ID_PATTERN.test(restored.requestNumber) ? restored.requestNumber : createRequestNumber());
  const draftReplaced = useRef(false);
  const [draftNotice, setDraftNotice] = useState(() => {
    switch (draftLoad.status) {
      case 'loaded': return '저장한 초안을 불러왔습니다.';
      case 'corrupt': return '저장한 초안을 읽을 수 없습니다.';
      case 'unsupported-version': return '이 버전에서 열 수 없는 초안입니다.';
      case 'storage-error': return '브라우저 저장소에 접근할 수 없습니다.';
      default: return '';
    }
  });
  const [raw, setRaw] = useState('');
  const [manualShop, setManualShop] = useState<Shop | ''>('');
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [drafts, setDrafts] = useState<PurchaseItem[]>([]);
  const [items, setItems] = useState<PurchaseItem[]>(() => [...(restored?.items ?? [])]);
  const [shippingGroups, setShippingGroups] = useState<ShippingGroup[]>(() => [...(restored?.shippingGroups ?? [])]);
  const [shippingConfirmations, setShippingConfirmations] = useState<ShippingConfirmation[]>(() => [...(restored?.shippingConfirmations ?? [])]);
  const [shippingDeferrals, setShippingDeferrals] = useState<ShippingDeferral[]>(() => [...(restored?.shippingDeferrals ?? [])]);
  const [query, setQuery] = useState('');
  const [shopFilter, setShopFilter] = useState<Shop | 'all'>('all');
  const [selection, setSelection] = useState<'all' | 'selected' | 'unselected'>('all');
  const [notice, setNotice] = useState('');
  const [copyState, setCopyState] = useState<CopyState>(null);
  const [inputChanged, setInputChanged] = useState(false);
  const [inputError, setInputError] = useState('');
  const [draftView, setDraftView] = useState(emptyDraftView);
  // 확인 목록에서 고른 줄. 검색·필터를 풀고 펼친 뒤 그 줄로 이동한다.
  const [draftJump, setDraftJump] = useState<{ id: string; count: number } | null>(null);
  useEffect(() => {
    if (!draftJump) return;
    const target = document.getElementById(reviewAnchor(draftJump.id));
    target?.scrollIntoView({ block: 'start' });
    target?.focus({ preventScroll: true });
  }, [draftJump]);
  function showDraft(id: string) {
    setDraftView(previous => revealDraft(previous, drafts, id));
    setDraftJump(previous => ({ id, count: (previous?.count ?? 0) + 1 }));
  }
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const listHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (analysis) resultHeading.current?.focus(); }, [analysis]);
  const [requestDepartment, setRequestDepartment] = useState<RequestDepartment | null>(restored?.requestDepartment ?? null);
  const [purpose, setPurpose] = useState(restored?.purpose ?? '');
  const [recentBudgets, setRecentBudgets] = useState<BudgetRef[]>(() => (restored?.recentBudgets ?? []).map(budget => ({ ...budget, id: budget.id ?? `budget:${budget.name}` })));
  const [favorites, setFavorites] = useState<BudgetRef[]>(() => (restored?.favoriteBudgets ?? []).map(budget => ({ ...budget, id: budget.id ?? `budget:${budget.name}` })));
  // 담을 때 뺀 품목. 저장한 초안을 열면 선택하지 않은 품목을 빼 둔 상품으로 본다.
  const [asideIds, setAsideIds] = useState<ReadonlySet<string>>(() => new Set((restored?.items ?? []).filter(item => !item.selected).map(item => item.id)));
  const [importNotes, setImportNotes] = useState<ImportNote[]>([]);
  const [priceBasis, setPriceBasis] = useState<PriceBasis>(() => initialPriceBasis(restored));
  const [basisNotice, setBasisNotice] = useState('');
  const activeItems = useMemo(() => countableItems(items), [items]);
  const { listed, aside } = useMemo(() => partitionItems(activeItems, asideIds), [activeItems, asideIds]);
  const visible = useMemo(() => filterItems(listed, query, shopFilter, selection), [listed, query, shopFilter, selection]);
  const selected = activeItems.filter(item => item.selected);
  const knownTotal = selected.reduce((sum, item) => sum + (item.calculatedAmount ?? 0), 0);
  const purposeMissing = purpose.trim() === '';
  const currentDraft = { items, purpose, recentBudgets, favoriteBudgets: favorites, requestNumber, requestDepartment, shippingGroups, shippingConfirmations, shippingDeferrals, priceBasis };
  // 마지막으로 저장했거나 불러온 내용. 이것과 다를 때만 나가기 전에 확인한다.
  const [savedPrint, setSavedPrint] = useState<string | null>(() => restored ? draftFingerprint(currentDraft) : null);
  const unsaved = hasUnsavedChanges(currentDraft, savedPrint);
  useEffect(() => watchLeave(window, unsaved), [unsaved]);

  const chosen = selectDraftItems(drafts);
  const shippingItems = activeItems.map(item => item.selected && !item.productName.trim() ? { ...item, selected: false } : item);
  // 장바구니 표시 배송비는 제안값이다. 담는 사람이 확인한 값만 확정한다.
  const shippingCards = buildShippingCards(shippingItems, shippingGroups, shippingConfirmations, shippingDeferrals);
  const applicableGroups = applyShippingConfirmations(shippingGroups, shippingItems, shippingConfirmations);
  const pending = countPending(shippingItems, shippingCards);
  const messageItems = shippingItems.filter(item => item.selected);
  const savedMessage = messageItems.length ? buildPurchaseMessage({
    purpose, requestId: requestNumber, requestDepartment, items: messageItems, shippingGroups: applicableGroups,
  }) : null;
  const savedPreview = savedMessage?.ok ? savedMessage.text : '';
  // 품목내역 표에서 고르면 필터를 풀고 그 품목 카드를 열어 초점을 옮긴다.
  const [editRequest, setEditRequest] = useState<{ id: string; count: number } | null>(null);
  useEffect(() => {
    if (!editRequest) return;
    const target = document.getElementById(itemAnchor(editRequest.id));
    const frame = requestAnimationFrame(() => {
      target?.scrollIntoView({ block: 'start' });
      target?.focus({ preventScroll: true });
      // 마우스로 눌렀을 때도 카드 머리가 위의 고정 막대에 가리지 않게 한다.
      if (target && shellRef.current) revealBelowBars(shellRef.current, target);
    });
    return () => cancelAnimationFrame(frame);
  }, [editRequest]);
  function editFromTable(itemNumber: number) {
    const id = savedMessage?.ok ? savedMessage.itemIds[itemNumber - 1] : undefined;
    if (!id) return;
    setQuery(''); setShopFilter('all'); setSelection('all');
    setEditRequest(previous => ({ id, count: (previous?.count ?? 0) + 1 }));
  }
  function showShipping() {
    const target = ['[data-need-focus="shipping"]', '[data-shipping-state="deferred"]', 'h2']
      .map(selector => document.querySelector<HTMLElement>(`#shipping-check ${selector}`)).find(Boolean);
    target?.scrollIntoView({ block: 'center' });
    target?.focus({ preventScroll: true });
  }
  const steps = buildSteps({
    hasAnalysis: analysis !== null, draftCount: drafts.length, itemCount: activeItems.length, selectedCount: pending.itemCount,
    budgetPending: pending.budgetItemIds.length, amountPending: pending.amountItemIds.length,
    shippingPending: pending.shippingKeys.length, shippingDeferred: pending.deferred, canCopy: savedPreview !== '', purposeMissing,
  });
  // 메시지가 바뀌면 이전 복사 결과를 지워 옛 메시지를 보내지 않게 한다.
  useEffect(() => {
    if (!copyState || copyState.text === savedPreview) return;
    setCopyState(null);
    setNotice(previous => previous === copyNotice(copyState.ok) ? '' : previous);
  }, [copyState, savedPreview]);
  const draftDuplicates = new Set(findPotentialDuplicates(items, chosen).map(match => match.incomingItemId));
  const addLabel = addButtonLabel(chosen.length, drafts.length - chosen.length, draftDuplicates.size > 0);

  // 선택은 한 곳에만 보인다. 담기 전 품목에 두 금액이 있으면 분석 결과에, 아니면 구매 목록에 둔다.
  const basisPlace = drafts.some(hasCouponPrice) ? 'results' : items.some(hasCouponPrice) ? 'list' : null;
  const basisControl = <PriceBasisControl basis={priceBasis} notice={basisNotice} onChange={changePriceBasis} />;

  function changePriceBasis(basis: PriceBasis) {
    const result = switchPriceBasis(drafts, items, basis);
    setPriceBasis(basis);
    setDrafts(result.drafts);
    setItems(result.items);
    setBasisNotice(priceBasisNotice(basis, result));
  }

  function resolveBudget(choice: BudgetChoice): BudgetRef {
    const name = choice.name.trim();
    const known = recentBudgets.find(budget => budget.name === name);
    return { id: choice.id ?? known?.id ?? `budget:${name}`, name };
  }

  function rememberBudgets(budgets: readonly BudgetRef[]) {
    setRecentBudgets(previous => {
      const merged = new Map([...budgets, ...previous].map(budget => [budget.id, budget]));
      return [...merged.values()].slice(0, 12);
    });
  }

  function applyBudget(itemIds: readonly string[], choice: BudgetChoice) {
    const budget = resolveBudget(choice);
    const result = assignBudget(items, itemIds, budget);
    if (!result.ok) { setNotice(result.message); return result; }
    setItems(result.items);
    rememberBudgets([budget]);
    setNotice('예산을 지정했습니다.');
    return { ok: true } as const;
  }

  function applyDraftBudget(itemIds: readonly string[], choice: BudgetChoice) {
    const budget = resolveBudget(choice);
    const result = assignBudget(drafts, itemIds, budget);
    if (!result.ok) return result;
    setDrafts(result.items);
    rememberBudgets([budget]);
    return { ok: true } as const;
  }

  function applySplit(itemId: string, allocations: readonly SplitAllocation[]): SplitResult {
    const resolved = allocations.map(allocation => ({ ...allocation, budget: resolveBudget(allocation.budget) }));
    const result = splitItemByBudget(items, itemId, resolved);
    if (!result.ok) return result;
    setItems(result.items);
    rememberBudgets(resolved.map(allocation => allocation.budget));
    setNotice('수량을 예산별로 나눴습니다.');
    return { ok: true };
  }

  function clearSplit(parentItemId: string) {
    const result = clearSplitWithBasis(items, parentItemId, priceBasis);
    if (!result.ok) { setNotice(result.message); return; }
    setItems(result.items);
    setNotice(result.notice);
  }

  function analyze() {
    if (!raw.trim()) { setInputError('장바구니 내용을 먼저 붙여넣어 주세요.'); return; }
    if (drafts.length && !window.confirm('현재 분석 결과를 새로 분석한 내용으로 바꿀까요?')) return;
    setInputError('');
    setInputChanged(false);
    const result = analyzeCart(raw, { importBatchId: crypto.randomUUID(), importedAt: new Date().toISOString() }, manualShop || undefined);
    setAnalysis({ ...result, raw }); setDrafts(applyPriceBasis(result.parsed?.items ?? [], priceBasis).items); setNotice(''); setBasisNotice('');
    setDraftView(emptyDraftView); setDraftJump(null);
    // 원문은 담기 전까지만 입력란에 두며, 브라우저 저장소와 서버에는 저장하지 않는다.
  }
  function addDrafts() {
    if (!analysis || !chosen.length) { setNotice('추가할 상품을 선택하고 상품명을 확인해 주세요.'); return; }
    const plan = planAdd(drafts, analysis.parsed?.shippingGroups ?? []);
    setShippingGroups(previous => [...previous, ...plan.groups]);
    setItems(previous => [...previous, ...plan.items]);
    setAsideIds(previous => new Set([...previous, ...plan.excludedIds]));
    const warnings = analysis.parsed?.warnings ?? [];
    if (analysis.shop && warnings.length) {
      const note = { key: drafts[0].importBatchId, shop: analysis.shop, warnings };
      setImportNotes(previous => [...previous, note]);
    }
    // 담은 원문은 비워 다음 장바구니를 바로 붙여넣게 한다. 분석한 뒤 고친 입력은 아직 쓰지 않았으므로 남긴다.
    if (raw === analysis.raw) { setRaw(''); setManualShop(''); }
    setDrafts([]); setAnalysis(null); setInputChanged(false); setInputError('');
    setBasisNotice(''); setDraftView(emptyDraftView); setDraftJump(null);
    listHeading.current?.focus();
    setNotice(addNotice(plan.chosenCount, plan.excludedIds.length));
  }
  function restoreAside(item: PurchaseItem) {
    setItems(previous => previous.map(entry => entry.id === item.id ? editItem(entry, { selected: true }) : entry));
    setAsideIds(previous => new Set([...previous].filter(id => id !== item.id)));
    setNotice(`‘${item.productName || '상품명 없는 품목'}’ 품목을 다시 담았어요. 예산과 금액을 확인해 주세요.`);
    // 마지막 하나를 담으면 접힌 목록이 사라진다.
    if (aside.length === 1) listHeading.current?.focus();
  }
  function removeItem(itemId: string, origin: HTMLButtonElement | null, review = false) {
    const container = origin?.closest(review ? '.draft-rows > li' : '.item-card');
    const next = (container?.nextElementSibling as HTMLElement | null) ?? null;
    const previous = (container?.previousElementSibling as HTMLElement | null) ?? null;
    restoreRemovedFocus(origin, () => [next, previous, review ? resultHeading.current : listHeading.current]);
    if (review) setDrafts(previous => previous.filter(item => item.id !== itemId));
    else setItems(previous => previous.filter(item => item.id !== itemId));
  }
  function confirmDelivery(groupId: string, fee: number, budgetId: string | null) {
    const result = confirmShippingFee(shippingGroups, shippingItems, shippingConfirmations, {
      groupId, fee, budgetId, confirmedAt: new Date().toISOString(),
    });
    if (!result.ok) return result;
    setShippingConfirmations(result.confirmations);
    setShippingDeferrals(previous => clearShippingDeferral(previous, groupId));
    return { ok: true } as const;
  }

  function deferDelivery(keys: readonly string[]) {
    let next = shippingDeferrals;
    for (const key of keys) {
      const result = deferShipping(shippingGroups, shippingItems, shippingConfirmations, next, key);
      if (!result.ok) return result;
      next = result.deferrals;
    }
    setShippingDeferrals(next);
    return { ok: true } as const;
  }

  const resumeDelivery = (keys: readonly string[]) => setShippingDeferrals(previous => keys.reduce(clearShippingDeferral, previous));

  function confirmFreeDelivery(itemIds: readonly string[], confirmed: boolean) {
    const result = setFreeShippingConfirmed(items, itemIds, confirmed);
    if (!result.ok) return result;
    setItems(result.items);
    resumeDelivery(itemIds);
    return { ok: true } as const;
  }

  function createShippingGroup(itemIds: readonly string[]) {
    const result = createManualShippingGroup(shippingGroups, items, { key: crypto.randomUUID(), itemIds });
    if (!result.ok) return { ok: false, message: result.message } as const;
    setShippingGroups(result.groups);
    setItems(result.items);
    resumeDelivery(itemIds);
    setNotice('배송비를 입력할 배송 그룹을 만들었습니다. 배송비를 확인해 주세요.');
    return { ok: true, groupId: result.group.id } as const;
  }

  function removeShippingGroup(groupId: string) {
    const result = removeManualShippingGroup(shippingGroups, items, shippingConfirmations, groupId);
    if (!result.ok) { setNotice(result.message); return; }
    setShippingGroups(result.groups);
    setItems(result.items);
    setShippingConfirmations(result.confirmations);
    resumeDelivery([groupId]);
    setNotice('직접 입력 배송 그룹을 해제했습니다.');
  }

  function saveDraft() {
    if (draftLoad.status === 'unsupported-version') {
      setDraftNotice('더 새로운 버전의 초안이 있어 덮어쓰지 않았습니다.');
      return;
    }
    if (draftLoad.status === 'corrupt' && !draftReplaced.current) {
      if (!window.confirm('기존 초안을 읽을 수 없습니다. 현재 목록으로 덮어쓸까요?')) return;
    }
    const result = draftStore.save(currentDraft);
    if (result.status === 'saved') {
      draftReplaced.current = true;
      setSavedPrint(draftFingerprint(currentDraft));
      setDraftNotice('이 브라우저에 초안을 저장했습니다.');
    } else if (result.status === 'invalid-draft') {
      setDraftNotice('목록을 초안으로 저장할 수 없습니다. 품목 값을 확인해 주세요.');
    } else if (result.status === 'storage-error') {
      setDraftNotice(result.reason === 'quota' ? '브라우저 저장 공간이 부족합니다.' : '브라우저에 초안을 저장할 수 없습니다.');
    }
  }

  function startNewRequest() {
    const result = requestNewDraft(currentDraft, draftStore, message => window.confirm(message));
    if (!result) return;
    // 초안에 들어가는 값. 예산 목록과 요청 부서는 그대로 둔다.
    setRequestNumber(result.draft.requestNumber);
    setItems([]); setPurpose(''); setShippingGroups([]); setShippingConfirmations([]); setShippingDeferrals([]);
    // 화면에만 있는 값
    setRaw(''); setManualShop(''); setAnalysis(null); setDrafts([]); setInputChanged(false); setInputError('');
    setQuery(''); setShopFilter('all'); setSelection('all'); setAsideIds(new Set()); setImportNotes([]); setBasisNotice(''); setEditRequest(null); setDraftView(emptyDraftView); setDraftJump(null);
    if (result.saved) { draftReplaced.current = true; setSavedPrint(draftFingerprint(result.draft)); }
    setDraftNotice(result.notice);
    setNotice(result.notice);
    document.getElementById('cart-input')?.focus();
  }

  async function copyPreview() {
    const text = savedPreview;
    let ok = true;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      ok = false;
    }
    setCopyState({ ok, text });
    setNotice(copyNotice(ok));
  }
  return <div className="shell" ref={shellRef}>
    <header className="topbar"><div className="brand"><span className="brand-mark">품</span><span>품의톡<small>구매 요청</small></span></div><span className="local-badge"><span /> 내 컴퓨터에서 작업 중</span></header>
    <main className="layout">
      <div className="page-intro"><div><p className="eyebrow">PURCHASE REQUEST</p><h1>구매할 물품을 모아보세요</h1><p>쇼핑몰 장바구니에 상품을 담은 뒤 복사해 붙여넣으세요.</p></div><div className="step-note"><span>1</span> 가져오기 <i /> <span>2</span> 확인하고 담기 <i /> <span>3</span> 목록 정리</div></div>
      <ShopShortcuts />
      <UsageGuide />
      <div className="columns with-steps"><StepRail steps={steps} /><div className="primary-column">
        <section className="panel import-panel"><div className="panel-title"><div><div className="section-kicker">가져오기</div><h2>장바구니 붙여넣기</h2><p>쇼핑몰의 장바구니 내용을 복사해 아래에 붙여넣어 주세요.</p></div><div className="section-icon" aria-hidden="true">▤</div></div>
          <label className="sr-only" htmlFor="cart-input">장바구니 내용</label><textarea id="cart-input" value={raw} aria-invalid={!!inputError} aria-describedby={inputError ? "cart-error" : undefined} onChange={e => { setRaw(e.target.value); setInputError(''); if (analysis) setInputChanged(true); }} placeholder={'쇼핑몰 장바구니에서 복사한 내용을\n여기에 붙여넣어 주세요.'} />
          {inputError && <p className="alert" id="cart-error" role="alert">{inputError}</p>}
          <div className="privacy-note">입력한 내용은 현재 화면에서만 사용하며 저장하거나 전송하지 않습니다.</div>
          <ClipboardLinkCheck />
          <div className="import-actions"><label className="select-label">쇼핑몰 <select value={manualShop} onChange={e => { setManualShop(e.target.value as Shop | ''); if (analysis) setInputChanged(true); }}><option value="">자동 판별</option><ShopOptions includePreparing /></select></label><button className="primary" type="button" onClick={analyze}>내용 분석하기</button></div>
        </section>
        {analysis && <section className="panel results" id="analysis-results"><div className="section-heading"><div><div className="section-kicker">분석 결과</div><h2 ref={resultHeading} tabIndex={-1}>가져올 품목 확인</h2></div><a className="preview-link" href="#final-message">완성된 메시지 보기</a></div>
          {inputChanged && <p className="alert" role="status">입력이 바뀌었습니다. 아래는 이전 분석 결과입니다.</p>}
          {analysis.detection.status === 'preparing' ? <div className="alert" role="status">{COUPANG_PREPARATION_NOTICE}</div> : analysis.detection.status === 'mixed' ? <div className="alert">여러 쇼핑몰이 섞여 있습니다. 쇼핑몰별로 나누어 다시 붙여넣어 주세요.</div> : analysis.detection.status === 'unsupported' ? <div className="alert">지원하지 않는 쇼핑몰입니다.</div> : !analysis.parsed ? <div className="alert">쇼핑몰을 확실히 판별하지 못했습니다. 쇼핑몰을 직접 선택해 다시 분석해 주세요.</div> : <><p className="result-note">{shopNames[analysis.shop!]} · 내용과 금액을 확인한 후 목록에 담아 주세요.</p><AnalysisReview drafts={drafts} warnings={analysis.parsed.warnings} onJump={showDraft} />
            {basisPlace === 'results' && basisControl}
            {draftDuplicates.size > 0 && <div className="alert" role="status">목록에 비슷한 품목이 있습니다. {chosen.filter(item => draftDuplicates.has(item.id)).map(item => item.productName).join(', ')}</div>}
            {chosen.length === 0 && <p id="draft-selection-hint" role="status">담을 품목을 선택하고 상품명을 확인해 주세요.</p>}
            <div className="add-row"><button className="primary add-button" type="button" disabled={chosen.length === 0} aria-describedby={chosen.length === 0 ? 'draft-selection-hint' : undefined} onClick={addDrafts}>{addLabel}</button></div>
            <PurchaseStatusSummary items={drafts} />
            {drafts.length > 0 && <section aria-label="담기 전 예산 지정">
              <h3>담기 전 예산 지정</h3>
              <p>{chosen.length ? '선택한 품목에 예산을 지정하면 구매 목록에 담을 때 함께 옮겨집니다.' : '예산을 지정할 품목을 선택하고 상품명을 확인해 주세요.'}</p>
              <BudgetBulkBar key={drafts[0].importBatchId} items={chosen} recentBudgets={recentBudgets} favoriteBudgets={favorites} onAssignBudget={applyDraftBudget} />
            </section>}
            {drafts.length > 0 && <DraftList drafts={drafts} view={draftView} duplicates={draftDuplicates} onView={setDraftView}
              onChange={next => setDrafts(prev => prev.map(i => i.id === next.id ? next : i))}
              renderDetail={(item, change) => <ItemCard review embedded item={item} onChange={change} onRemove={origin => removeItem(item.id, origin, true)} />} />}
            <ReviewReminder drafts={drafts} warnings={analysis.parsed.warnings} />
            <button className="primary add-button" type="button" disabled={chosen.length === 0} aria-describedby={chosen.length === 0 ? 'draft-selection-hint' : undefined} onClick={addDrafts}>{addLabel}</button></>}
        </section>}
        <section key={requestNumber} className="panel list-panel" id="purchase-items"><div className="section-heading"><div><div className="section-kicker">구매 목록</div><h2 ref={listHeading} tabIndex={-1}>담아둔 품목 <span className="title-count">{listed.length}</span></h2><p>금액을 확인하고 예산을 정해 주세요. 상품 내용은 카드의 ‘상품 수정’에서 고쳐요.</p></div></div>
          <ImportNotes notes={importNotes} />
          {basisPlace === 'list' && basisControl}
          <div className="filters"><label className="search"><span aria-hidden="true">⌕</span><input aria-label="품목 검색" value={query} onChange={e => setQuery(e.target.value)} placeholder="상품명, 판매처, 옵션 검색" /></label><select aria-label="쇼핑몰 필터" value={shopFilter} onChange={e => setShopFilter(e.target.value as Shop | 'all')}><option value="all">전체 쇼핑몰</option><ShopOptions /></select><select aria-label="선택 상태 필터" value={selection} onChange={e => setSelection(e.target.value as typeof selection)}><option value="all">전체 상태</option><option value="selected">선택됨</option><option value="unselected">선택 안 됨</option></select></div>
          {pending.itemCount > 0 && <InputProgress counts={pending} purposeMissing={purposeMissing} />}
          <BudgetBulkBar items={visible} recentBudgets={recentBudgets} favoriteBudgets={favorites} onAssignBudget={applyBudget} />
          {visible.length ? <div className="cards">{visible.map(item => <ItemCard key={item.id} item={item} openRequest={editRequest?.id === item.id ? editRequest.count : 0} todo={itemTodo(item, shippingCards.find(card => card.itemIds.includes(item.id)))} onChange={next => setItems(prev => prev.map(i => i.id === next.id ? next : i))} onRemove={origin => removeItem(item.id, origin)}>
            <InlineBudget item={item} recentBudgets={recentBudgets} favoriteBudgets={favorites} onAssignBudget={applyBudget} onSplitItem={applySplit} onClearSplit={clearSplit} />
            <ItemShipping item={item} cards={shippingCards} />
          </ItemCard>)}</div> : <div className="empty"><div className="empty-icon">▧</div><strong>{listed.length ? '조건에 맞는 품목이 없습니다' : '아직 담긴 품목이 없어요'}</strong><p>{listed.length ? '검색어나 필터를 바꿔 보세요.' : aside.length ? '아래 ‘빼 둔 상품’에서 다시 담을 수 있어요.' : '쇼핑몰 장바구니를 복사해 붙여넣고 분석해 보세요.'}</p></div>}
          <SetAsideList items={aside} onRestore={restoreAside} />
        </section>
        {activeItems.length > 0 && <ShippingControls key={`shipping-${requestNumber}`} cards={shippingCards} onConfirm={confirmDelivery}
          onClear={groupId => setShippingConfirmations(previous => clearShippingConfirmation(previous, groupId))}
          onDefer={deferDelivery} onResume={resumeDelivery} onFree={confirmFreeDelivery} onCreate={createShippingGroup} onRemove={removeShippingGroup} />}
        {listed.length > 0 && <details className="panel advanced-setup">
          <summary>품목별 예산 상세 정리 (모아서 보기)</summary>
          <BudgetControls hideBulk items={listed} recentBudgets={recentBudgets} favoriteBudgets={favorites} onAssignBudget={applyBudget} onSplitItem={applySplit} onClearSplit={clearSplit} />
          {recentBudgets.length > 0 && <section className="panel"><h2>예산 즐겨찾기</h2>{recentBudgets.map(budget => <label key={budget.id}><input type="checkbox" checked={favorites.some(item => item.id === budget.id)} onChange={event => { const checked = event.target.checked; setFavorites(previous => checked ? [...previous, budget] : previous.filter(item => item.id !== budget.id)); }} />{budget.name}</label>)}</section>}
        </details>}
        {drafts.length === 0 && <NextCheckBar counts={pending} />}
      </div><aside className="side-column"><section className="panel request-info" id="request-info">
          <h2>요청 정보</h2>
          {messageItems.length > 0 && <PurchaseStatusSummary items={messageItems} />}
          <label className="field">구매 목적<input id="purpose-input" value={purpose} onChange={e => setPurpose(e.target.value)} placeholder="예: 수업 준비물 구입" /></label>
          <RequestDepartmentField value={requestDepartment} onChange={setRequestDepartment} />
          {requestDepartment === null && <p>메시지에 요청 부서가 포함되지 않습니다.</p>}
          <p>품의 메시지는 맨 아래 '완성된 품의 메시지'에서 한 번에 확인합니다.</p>
        </section><section className="panel summary"><div className="section-kicker">현재 목록</div><h2>구매 현황</h2><div className="summary-row"><span>담긴 품목</span><strong>{listed.length}개</strong></div><div className="summary-row"><span>선택한 품목</span><strong>{selected.length}개</strong></div><div className="summary-total"><span>선택 품목 계산 금액</span><strong>{won(knownTotal)}</strong><small>{totalNote(selected)}</small></div><div className="summary-help">배송비와 최종 금액은 주문 전 직접 확인해 주세요.</div></section>
        <section className="panel"><h2>구매 요청 초안</h2><p>목록과 예산을 이 브라우저에 저장합니다. 붙여넣은 원문과 담기 전 품목은 저장하지 않습니다. 저장하지 않은 변경이 있으면 새로고침하거나 닫기 전에 확인창이 뜹니다.</p><div className="draft-actions"><button type="button" className="secondary" onClick={saveDraft}>초안 저장</button><button type="button" className="secondary" onClick={startNewRequest}>새 요청</button></div><p role="status">{draftNotice}</p><p>'새 요청'은 목록을 비우고 새 요청번호를 만듭니다. 같은 요청을 고쳐 다시 보낼 때는 누르지 않습니다.</p></section>
      </aside></div>
      <section className="panel final-message" id="final-message" aria-labelledby="final-message-title">
        <div className="section-kicker">마지막 단계</div>
        <h2 id="final-message-title">완성된 품의 메시지</h2>
        <p>메시지를 복사해 쿨메신저에서 품의 담당자에게 직접 보내세요.</p>
        {savedMessage && !savedMessage.ok && <p className="alert" role="alert">{savedMessage.message}</p>}
        <label className="sr-only" htmlFor="message-text">완성된 품의 메시지</label>
        <textarea id="message-text" readOnly value={savedPreview} placeholder="구매 목록에 품목을 담고 선택하면 완성된 메시지가 여기에 표시됩니다." />
        {pending.itemCount > 0 && <SendCheck counts={pending} purposeMissing={purposeMissing} />}
        <button type="button" className="primary" disabled={!savedPreview} onClick={copyPreview}>품의 메시지 복사</button>
        <CopyResult copy={copyState} message={savedPreview} />
        {savedMessage?.ok && <p><a className="item-table-link" href="#item-table">품목내역 표 보기</a></p>}
      </section>
      {savedMessage?.ok && <ItemTablePreview key={`table-${requestNumber}`} message={savedMessage.message} messageText={savedMessage.text} onEditItem={editFromTable} onShipping={showShipping} />}
      <div className="notice" role="status" aria-live="polite">{notice}</div>
    </main>
  </div>;
}
