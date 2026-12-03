import type { LinkSummary } from '../../../clipboard/item-links.ts';

const MAX_HTML = 2_000_000;

/** 분석 전까지 메모리에만 두는 붙여넣기 서식. 같은 입력칸의 여러 붙여넣기를 이어 두며 저장하지 않는다. */
export function appendPastedHtml(previous: string, html: string): string {
  if (!html) return previous;
  if (!previous) return html.length <= MAX_HTML ? html : '';
  return previous.length + html.length + 1 <= MAX_HTML ? `${previous}\n${html}` : previous;
}

export function linkSummaryText({ linked, total }: LinkSummary): string {
  if (total === 0) return '';
  if (linked === 0) return '상품 링크를 찾지 못했습니다 · 담당자가 상품명으로 찾아야 합니다';
  if (linked < total) return `상품 링크 ${linked}/${total}개 연결 · 나머지는 담당자가 상품명으로 찾아야 합니다`;
  return `상품 링크 ${linked}/${total}개 연결`;
}
