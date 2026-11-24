// 내보내기 표를 붙여넣기용 TSV로 바꾼다. 셀 안의 탭·개행은 공백으로 바꿔 셀·행이 쪼개지지 않게 하고,
// 스프레드시트가 수식으로 실행할 수 있는 문자열은 앞에 작은따옴표를 붙여 텍스트로 만든다.
import type { ApprovalExportCell, ApprovalExportSheet, ApprovalExportWorkbook } from './approval-data.ts';

// 앞 공백을 무시하고 =, +, -, @(전각 포함)로 시작하면 수식으로 해석될 수 있다.
const FORMULA_START = /^\s*[=+\-@＝＋－＠]/;

export function sanitizeTsvCell(cell: ApprovalExportCell): string {
  if (cell === null) return '';
  if (typeof cell === 'number') {
    if (!Number.isSafeInteger(cell)) throw new RangeError('TSV 숫자 셀은 안전한 정수여야 합니다.');
    return String(cell);
  }
  const flat = cell.replace(/\r\n|[\t\r\n]/g, ' ');
  return FORMULA_START.test(flat) ? `'${flat}` : flat;
}

/** 행 구분은 CRLF, 셀 구분은 탭이다. 빈 시트는 빈 문자열이다. */
export function sheetToTsv(sheet: ApprovalExportSheet): string {
  return sheet.rows.map((row) => row.map(sanitizeTsvCell).join('\t')).join('\r\n');
}

export function workbookSheetToTsv(workbook: ApprovalExportWorkbook, sheetName: string): string {
  const sheet = workbook.sheets.find((s) => s.name === sheetName);
  if (!sheet) throw new RangeError(`시트 ${sheetName}이(가) 없습니다.`);
  return sheetToTsv(sheet);
}
