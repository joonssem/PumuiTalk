import React, { useId } from 'react';
import { isAmountConfirmed } from '../../../domain/purchase/amount.ts';
import type { PurchaseItem } from '../../../parsers/types.ts';
import { editItem } from '../model.ts';
import { reviewAnchor, reviewLabels } from '../review/AnalysisReview.tsx';
import { filterDraftView, keepDraft, selectionSummary, toggleDraft, visibleDrafts } from './draft-list-state.ts';
import type { DraftView } from './draft-list-state.ts';
import './draft-list.css';

type Props = {
  drafts: readonly PurchaseItem[];
  view: DraftView;
  /** 목록에 이미 있는 품목과 비슷한 분석 품목. */
  duplicates: ReadonlySet<string>;
  onView: (view: DraftView) => void;
  onChange: (item: PurchaseItem) => void;
  /** 펼친 줄의 입력 칸. 고친 값은 change로 알린다. */
  renderDetail: (item: PurchaseItem, change: (next: PurchaseItem) => void) => React.ReactNode;
};

const won = (value: number | null) => value === null ? '금액 미확인' : `${value.toLocaleString('ko-KR')}원`;

function Row({ item, open, duplicate, onToggle, onChange, renderDetail }: {
  item: PurchaseItem; open: boolean; duplicate: boolean; onToggle: () => void; onChange: (item: PurchaseItem) => void;
} & Pick<Props, 'renderDetail'>) {
  const detailId = useId();
  const name = item.productName || '상품명 없는 품목';
  const full = item.option ? `${name} 옵션 ${item.option}` : name;
  const warningLabels = reviewLabels(item.warnings);
  const unconfirmedAmount = item.selected && !isAmountConfirmed(item);
  const flags = [
    ...(item.productName.trim() ? [] : ['상품명 입력 필요']),
    ...warningLabels,
    ...(unconfirmedAmount && !warningLabels.includes('금액 확인') ? ['금액 확인 전'] : []),
    ...(duplicate && item.selected ? ['중복 후보'] : []),
  ];
  return <li id={reviewAnchor(item.id)} tabIndex={-1} data-state={flags.length ? 'review' : undefined} data-selected={item.selected}>
    <div className="draft-row">
      <label className="draft-pick"><input type="checkbox" aria-label={`${full} 선택`} checked={item.selected} onChange={event => onChange(editItem(item, { selected: event.target.checked }))} /></label>
      <span className="draft-seller">{item.seller || '판매업체 미확인'}</span>
      <span className="draft-name"><strong>{item.productName || '상품명 없음'}</strong>
        {item.option && <span>옵션 {item.option}</span>}
        {item.budgetName && <span className="draft-budget">예산 {item.budgetName}</span>}
        {flags.length > 0 && <span className="draft-flags">{flags.map(label => <span key={label} className="flag" data-flag="todo">▲ {label}</span>)}</span>}
      </span>
      <span className="draft-quantity">{item.quantity === null ? '수량 미확인' : `수량 ${item.quantity}${item.unit ?? '개'}`}</span>
      <span className="draft-amount">{won(item.calculatedAmount)}</span>
      <button type="button" aria-expanded={open} aria-controls={open ? detailId : undefined} aria-label={`${full} ${open ? '접기' : '펼치기'}`} onClick={onToggle}>{open ? '접기' : '펼치기'}</button>
    </div>
    {open && <div id={detailId} className="draft-detail">{renderDetail(item, onChange)}</div>}
  </li>;
}

/** 분석 결과를 한 상품 한 줄로 보인다. 필요한 줄만 펼쳐 고친다. */
export function DraftList({ drafts, view, duplicates, onView, onChange, renderDetail }: Props) {
  const visible = visibleDrafts(drafts, view);
  // 고친 줄은 검색·필터 조건에서 벗어나도 바로 사라지지 않게 남긴다.
  const change = (next: PurchaseItem) => { onView(keepDraft(view, next.id)); onChange(next); };
  return <section className="draft-list" aria-label="분석한 상품 목록">
    <div className="draft-tools">
      <label className="search"><span aria-hidden="true">⌕</span><input aria-label="분석 결과 검색" value={view.query} placeholder="상품명, 옵션, 판매업체 검색"
        onChange={event => onView(filterDraftView(view, { query: event.target.value }))} /></label>
      <label className="draft-only"><input type="checkbox" checked={view.onlySelected} onChange={event => onView(filterDraftView(view, { onlySelected: event.target.checked }))} />선택한 것만 보기</label>
    </div>
    <p className="draft-count" role="status"><strong>{selectionSummary(drafts)}</strong>{visible.length < drafts.length && ` · 지금 보이는 상품 ${visible.length}개`}</p>
    {visible.length ? <ul className="draft-rows">{visible.map(item => <Row key={item.id} item={item} open={view.open.has(item.id)} duplicate={duplicates.has(item.id)}
      onToggle={() => onView(toggleDraft(view, item.id))} onChange={change} renderDetail={renderDetail} />)}</ul>
      : <p className="draft-empty">조건에 맞는 상품이 없어요. 검색어나 필터를 바꿔 보세요. 선택은 그대로예요.</p>}
  </section>;
}
