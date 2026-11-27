import type { PurchaseItem } from '../../../parsers/types.ts';
import { filterItems, selectDraftItems } from '../model.ts';

/** 분석 결과 목록의 화면 상태. 선택은 품목에 있으므로 검색이나 필터를 바꿔도 유지된다. */
export type DraftView = {
  query: string;
  onlySelected: boolean;
  /** 펼친 줄. */
  open: ReadonlySet<string>;
  /** 지금 검색·필터를 건 뒤에 고친 줄. 조건에서 벗어나도 사라지지 않게 남긴다. */
  kept: ReadonlySet<string>;
};

export const emptyDraftView: DraftView = { query: '', onlySelected: false, open: new Set(), kept: new Set() };

export function visibleDrafts(drafts: readonly PurchaseItem[], view: DraftView): PurchaseItem[] {
  const matched = new Set(filterItems([...drafts], view.query, 'all', view.onlySelected ? 'selected' : 'all').map(item => item.id));
  return drafts.filter(item => matched.has(item.id) || view.kept.has(item.id));
}

export const filterDraftView = (view: DraftView, changes: Partial<Pick<DraftView, 'query' | 'onlySelected'>>): DraftView =>
  ({ ...view, ...changes, kept: new Set() });

export const keepDraft = (view: DraftView, id: string): DraftView => ({ ...view, kept: new Set([...view.kept, id]) });

export function toggleDraft(view: DraftView, id: string): DraftView {
  const open = new Set(view.open);
  if (!open.delete(id)) open.add(id);
  return { ...view, open };
}

/** 확인 목록에서 고른 줄을 펼친다. 검색이나 필터에 가려 있으면 먼저 푼다. */
export function revealDraft(view: DraftView, drafts: readonly PurchaseItem[], id: string): DraftView {
  const base = visibleDrafts(drafts, view).some(item => item.id === id) ? view : filterDraftView(view, { query: '', onlySelected: false });
  return { ...base, open: new Set([...base.open, id]) };
}

export function selectionSummary(drafts: readonly PurchaseItem[]): string {
  const selected = drafts.filter(item => item.selected).length;
  const unnamed = selected - selectDraftItems(drafts).length;
  return `${drafts.length}개 중 ${selected}개 선택${unnamed ? ` (상품명이 없는 ${unnamed}개는 담기지 않아요)` : ''}`;
}
