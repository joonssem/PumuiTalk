// 내보내기 전 검토 결과에서 K-에듀파인 품목내역 양식(3행 머리글 9열)의 품목 행을 만든다.
// 담당자가 에듀파인에 그대로 옮기는 자료이므로 확인된 금액과 확정 배송비만 쓰고, 하나라도 확인 전이면 만들지 않는다.
// 엑셀 직렬화는 edufine-xlsx.ts, 기안문 본문은 draft-text.ts가 맡는다.
import { shopNames } from '../domain/shop.ts';
import type { ExportReview, ReviewableVersion } from '../domain/approval/review.ts';
import { cleanSpec } from './item-table.ts';

export const EDUFINE_ITEM_HEADER = ['순번', '* 내용', 'S2B물품번호', '규격', '수량', '단위', '예상단가', '* 예상금액', '수수료'] as const;

export interface EdufineRow {
  kind: 'item' | 'shipping';
  no: number;
  content: string;
  spec: string | null;
  quantity: number;
  unit: string;
  unitPrice: number;
  amount: number;
}

export type EdufineItemsResult =
  | {
    ok: true;
    rows: EdufineRow[];
    /** 품목과 배송비 행의 예상금액 합. */
    total: number;
    /** 배송비 행을 뺀 품목 수. */
    itemCount: number;
    /** 고른 품목의 쇼핑몰 표시 이름(처음 나온 순서). */
    shops: string[];
    /** 고른 요청의 구매 목적(처음 나온 순서, 중복 제외). */
    purposes: string[];
  }
  | { ok: false; code: 'export-blocked' | 'needs-confirmation' | 'total-mismatch'; message: string; details: string[] };

const DEFAULT_UNIT = '개';
const LUMP_UNIT = '식';
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();
const pushUnique = (list: string[], value: string) => { if (value && !list.includes(value)) list.push(value); };

export function buildEdufineItems(review: ExportReview, versions: readonly ReviewableVersion[]): EdufineItemsResult {
  if (!review.canExport) {
    return { ok: false, code: 'export-blocked', message: review.blockers[0]?.detail ?? '검토 차단 사유가 있어 만들 수 없습니다.', details: review.blockers.map((b) => b.detail) };
  }
  const byId = new Map(versions.map((version) => [version.versionId, version]));
  const order: string[] = [];
  for (const line of review.lines) if (!order.includes(line.versionId)) order.push(line.versionId);

  const rows: EdufineRow[] = [];
  const details: string[] = [];
  const shops: string[] = [];
  const purposes: string[] = [];
  for (const versionId of order) {
    const version = byId.get(versionId);
    const message = version?.message;
    if (!version || !message) {
      details.push('검토 결과의 요청을 찾을 수 없습니다.');
      continue;
    }
    const label = version.requestId ?? '요청번호 미확인';
    pushUnique(purposes, oneLine(message.purpose));
    const lines = review.lines.filter((line) => line.versionId === versionId);
    for (const { item } of lines) {
      const where = `${label} ${item.number}번 품목`;
      if (item.amount.value === null || item.amount.status !== 'confirmed') {
        details.push(`${where}의 금액이 확인되지 않았습니다.`);
        continue;
      }
      if (item.quantity === null) {
        details.push(`${where}의 수량이 확인되지 않았습니다.`);
        continue;
      }
      if (item.shipping.kind === 'item' && !(item.shipping.fee.status === 'confirmed' && item.shipping.fee.value === 0)) {
        details.push(`${where}의 개별 배송비가 확인되지 않았습니다.`);
        continue;
      }
      if (item.shop !== null) pushUnique(shops, shopNames[item.shop]);
      const unit = item.unit?.trim() || DEFAULT_UNIT;
      const spec = cleanSpec(item.shop, item.option);
      const unitPrice = item.unitPrice.value;
      const exact = unitPrice !== null && unitPrice * item.quantity === item.amount.value;
      rows.push(exact
        ? { kind: 'item', no: 0, content: oneLine(item.productName), spec, quantity: item.quantity, unit, unitPrice, amount: item.amount.value }
        // 할인 끝수 등으로 단가가 나누어떨어지지 않으면 1식으로 쓰고 원래 수량은 규격에 남긴다.
        : {
          kind: 'item', no: 0, content: oneLine(item.productName), spec: [spec, `${item.quantity}${unit}`].filter(Boolean).join(', '),
          quantity: 1, unit: LUMP_UNIT, unitPrice: item.amount.value, amount: item.amount.value,
        });
    }
    const chosen = new Set(lines.map((line) => line.item.number));
    for (const group of message.shippingGroups) {
      if (!group.itemNumbers.some((n) => chosen.has(n))) continue;
      if (group.fee.status !== 'confirmed' || group.fee.value === null) {
        details.push(`${label} 배송 그룹 ${group.label}의 배송비가 확정되지 않았습니다.`);
        continue;
      }
      if (group.fee.value === 0) continue;
      rows.push({
        kind: 'shipping', no: 0, content: '배송비', spec: group.seller, quantity: 1, unit: LUMP_UNIT,
        unitPrice: group.fee.value, amount: group.fee.value,
      });
    }
  }
  if (details.length > 0) {
    return { ok: false, code: 'needs-confirmation', message: '에듀파인 양식에는 확인된 금액만 넣습니다. 아래 항목을 먼저 확인해 주세요.', details };
  }
  rows.forEach((row, index) => { row.no = index + 1; });
  const total = rows.reduce((sum, row) => sum + row.amount, 0);
  if (!Number.isSafeInteger(total) || total !== review.totals.confirmedTotal) {
    return { ok: false, code: 'total-mismatch', message: '품목내역 합계가 검토 합계와 다릅니다.', details: [] };
  }
  return { ok: true, rows, total, itemCount: rows.filter((row) => row.kind === 'item').length, shops, purposes };
}
