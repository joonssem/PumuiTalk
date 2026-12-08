// K-에듀파인 품목내역 양식으로 XLSX를 만든다: Sheet1, 1행 '품목내역' 제목, 3행 머리글 5열(내용·규격·단위·수량·예상단가), 4행부터 품목.
// 금액 열이 없으므로 행마다 수량×예상단가가 금액과 같아야 한다. 문자열은 원시 값으로만 넣어 수식이 되지 않게 한다.
import ExcelJS from 'exceljs';
import { EDUFINE_ITEM_HEADER } from './edufine-items.ts';
import type { EdufineRow } from './edufine-items.ts';

const WIDTHS = [58, 24, 8, 10, 14];
const AMOUNT_FORMAT = '#,##0';

export async function buildEdufineXlsx(rows: readonly EdufineRow[]): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Sheet1');
  const last = EDUFINE_ITEM_HEADER.length;
  sheet.mergeCells(1, 1, 1, last);
  const title = sheet.getCell(1, 1);
  title.value = '품목내역';
  title.font = { bold: true, size: 14 };
  title.alignment = { horizontal: 'center' };
  sheet.mergeCells(2, 1, 2, last);
  const header = sheet.getRow(3);
  header.values = [...EDUFINE_ITEM_HEADER];
  header.font = { bold: true };
  header.alignment = { horizontal: 'center', vertical: 'middle' };
  for (const row of rows) {
    for (const value of [row.quantity, row.unitPrice]) {
      if (!Number.isSafeInteger(value)) throw new Error('안전한 정수만 숫자 셀로 내보낼 수 있습니다.');
    }
    if (row.quantity * row.unitPrice !== row.amount) throw new Error('수량×예상단가가 금액과 다릅니다.');
    sheet.addRow([row.content, row.spec, row.unit, row.quantity, row.unitPrice]);
  }
  WIDTHS.forEach((width, index) => { sheet.getColumn(index + 1).width = width; });
  sheet.getColumn(5).numFmt = AMOUNT_FORMAT;
  const bytes = await workbook.xlsx.writeBuffer();
  return new Uint8Array(bytes);
}
