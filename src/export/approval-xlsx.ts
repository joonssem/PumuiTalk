import ExcelJS from 'exceljs';
import type { ApprovalExportWorkbook } from './approval-data.ts';

/** 브라우저 메모리에서 통합 문서의 XLSX 바이트를 만든다. */
export async function buildApprovalXlsx(input: ApprovalExportWorkbook): Promise<Uint8Array> {
  if (!input.sheets.length) throw new Error('내보낼 시트가 없습니다.');
  const workbook = new ExcelJS.Workbook();
  for (const { name, rows } of input.sheets) {
    if (name.length > 31) throw new Error('시트 이름은 31자 이하여야 합니다.');
    const sheet = workbook.addWorksheet(name);
    for (const row of rows) {
      for (const value of row) {
        if (typeof value === 'number' && !Number.isSafeInteger(value)) {
          throw new Error('안전한 정수만 숫자 셀로 내보낼 수 있습니다.');
        }
        if (value !== null && typeof value !== 'string' && typeof value !== 'number') {
          throw new Error('셀에는 문자열, 숫자 또는 빈 값만 사용할 수 있습니다.');
        }
      }
      // 원시 문자열 대입은 ExcelJS의 수식·하이퍼링크 객체를 만들지 않는다.
      sheet.addRow(Array.from(row));
    }
  }
  const bytes = await workbook.xlsx.writeBuffer();
  return new Uint8Array(bytes);
}
