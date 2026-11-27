import React, { useId } from 'react';
import type { PurchaseItem } from '../../../parsers/types.ts';

type Warning = PurchaseItem['warnings'][number];

// 앞에 있을수록 먼저 보인다. 선택과 누락은 요청할 품목 자체가 달라질 수 있다.
const labels: [Warning['code'], string][] = [
  ['selection', '선택 확인'], ['boundary', '빠진 상품 확인'], ['quantity', '수량 확인'], ['price', '금액 확인'],
  ['shipping', '배송비 확인'], ['subtotal', '합계 확인'], ['duplicate', '중복 확인'],
];
const rank = (code: Warning['code']) => labels.findIndex(([entry]) => entry === code);
const labelOf = (code: Warning['code']) => labels[rank(code)]?.[1] ?? '확인';

export const reviewLabels = (warnings: readonly Warning[]): string[] =>
  [...new Set([...warnings].sort((a, b) => rank(a.code) - rank(b.code)).map(warning => labelOf(warning.code)))];

export const reviewAnchor = (itemId: string) => `review-${itemId}`;

function jump(event: React.MouseEvent, id: string) {
  event.preventDefault();
  const target = document.getElementById(id);
  target?.scrollIntoView({ block: 'center' });
  target?.focus();
}

type Props = {
  drafts: readonly PurchaseItem[]; warnings: readonly Warning[];
  /** 목록이 줄을 보이게 한 뒤 이동할 때 쓴다. 없으면 바로 이동한다. */
  onJump?: (itemId: string) => void;
};

/** 담기 전 분석 결과에서 확인할 것. 파서 경고를 보여 줄 뿐 확인 여부는 저장하지 않는다. */
export function AnalysisReview({ drafts, warnings, onJump }: Props) {
  const headingId = useId();
  const flagged = drafts.filter(item => item.warnings.length > 0);
  if (!flagged.length && !warnings.length) return null;
  const selection = flagged.filter(item => item.warnings.some(warning => warning.code === 'selection')).length;
  return <section className="analysis-review" id="analysis-review" aria-labelledby={headingId} tabIndex={-1}>
    <h3 id={headingId}>▲ 담기 전에 확인해 주세요</h3>
    {warnings.length > 0 && <>
      <p><strong>분석 전체 알림 {warnings.length}건</strong></p>
      <ul className="review-warnings" tabIndex={0} aria-label="분석 전체 알림 목록">{[...warnings].sort((a, b) => rank(a.code) - rank(b.code)).map((warning, index) =>
        <li key={index}><span className="flag" data-flag="note">{labelOf(warning.code)}</span> {warning.message}</li>)}</ul>
    </>}
    {flagged.length > 0 && <>
      <p><strong>확인할 품목 {flagged.length}개</strong>{selection > 0 && ` · 선택 확인 ${selection}개`}</p>
      <ul className="review-items">{flagged.map(item => <li key={item.id}>
        <a href={`#${reviewAnchor(item.id)}`} onClick={event => { if (onJump) { event.preventDefault(); onJump(item.id); } else jump(event, reviewAnchor(item.id)); }}>{item.productName || '상품명 없음'}</a>
        {item.option && <span>옵션 {item.option}</span>}
        <span>{item.selected ? '담을 품목' : '담지 않음'} · {reviewLabels(item.warnings).join(', ')}</span>
      </li>)}</ul>
    </>}
  </section>;
}

/** 담기 버튼 앞에서 한 번 더 알린다. */
export function ReviewReminder({ drafts, warnings }: Omit<Props, 'onJump'>) {
  const count = drafts.filter(item => item.warnings.length > 0).length;
  if (!count && !warnings.length) return null;
  const text = [count ? `확인할 품목 ${count}개` : '', warnings.length ? `분석 전체 알림 ${warnings.length}건` : ''].filter(Boolean).join(' · ');
  return <p className="review-reminder">▲ {text} <a href="#analysis-review" onClick={event => jump(event, 'analysis-review')}>확인 목록 보기</a></p>;
}
