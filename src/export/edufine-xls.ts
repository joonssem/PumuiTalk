// K-에듀파인 품목내역 업로드 양식(품목내역(통합).xls)과 같은 파일을 만든다: .xls, 시트 '품목내역', 1행 머리글 5열, 2행부터 품목.
// 금액 열이 없으므로 행마다 수량×예상단가가 금액과 같아야 한다. 숫자는 양식처럼 일반 서식으로 둔다.
import { EDUFINE_ITEM_HEADER } from './edufine-items.ts';
import type { EdufineRow } from './edufine-items.ts';
import { buildXls } from './xls-writer.ts';
import type { XlsCell } from './xls-writer.ts';

const WIDTHS = [58, 24, 8, 10, 14];

export function buildEdufineXls(rows: readonly EdufineRow[]): Uint8Array {
  const table: XlsCell[][] = [[...EDUFINE_ITEM_HEADER]];
  for (const row of rows) {
    for (const value of [row.quantity, row.unitPrice, row.amount]) {
      if (!Number.isSafeInteger(value)) throw new Error('안전한 정수만 숫자 셀로 내보낼 수 있습니다.');
    }
    if (row.quantity * row.unitPrice !== row.amount) throw new Error('수량×예상단가가 금액과 다릅니다.');
    table.push([row.content, row.spec, row.unit, row.quantity, row.unitPrice]);
  }
  return buildXls('품목내역', table, WIDTHS);
}
