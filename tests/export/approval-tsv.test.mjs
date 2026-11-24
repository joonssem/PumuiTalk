// 모든 입력은 합성 데이터이다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { sanitizeTsvCell, sheetToTsv, workbookSheetToTsv } from '../../src/export/approval-tsv.ts';

test('tabs and line breaks inside cells never split cells or rows', () => {
  const tsv = sheetToTsv({ name: '품의 품목', rows: [
    ['상품', '옵션', '수량'],
    ['연필\t2B', '색상: 빨강\r\n두 번째 줄\n세 번째\r끝', 3],
  ] });
  const lines = tsv.split('\r\n');
  assert.equal(lines.length, 2);
  assert.ok(lines.every((line) => line.split('\t').length === 3));
  assert.deepEqual(lines[1].split('\t'), ['연필 2B', '색상: 빨강 두 번째 줄 세 번째 끝', '3']);
});

test('text that a spreadsheet would run as a formula is neutralized, numbers stay numbers', () => {
  const cases = [
    ['=1+1', "'=1+1"], ['+1', "'+1"], ['-1', "'-1"], ['@SUM(A1)', "'@SUM(A1)"],
    ['＝1+1', "'＝1+1"], ['＋1', "'＋1"], ['－1', "'－1"], ['＠x', "'＠x"],
    ['  =HYPERLINK("http://x")', "'  =HYPERLINK(\"http://x\")"], ['\t=1', "' =1"], ['\n+1', "' +1"],
    ['합성 연필', '합성 연필'], ['1,000원', '1,000원'], ['미확인', '미확인'], ["'이미 따옴표", "'이미 따옴표"],
  ];
  for (const [input, expected] of cases) assert.equal(sanitizeTsvCell(input), expected, JSON.stringify(input));
  assert.equal(sanitizeTsvCell(-0), '0');
  assert.equal(sanitizeTsvCell(1500), '1500');
  assert.equal(sanitizeTsvCell(null), '');
  assert.throws(() => sanitizeTsvCell(Number.NaN), RangeError);
  assert.throws(() => sanitizeTsvCell(1.5), RangeError);
});

test('workbookSheetToTsv picks a sheet by name and rejects unknown names', () => {
  const workbook = { sheets: [{ name: '합계', rows: [['항목', '금액'], ['확인 합계', 5000]] }] };
  assert.equal(workbookSheetToTsv(workbook, '합계'), '항목\t금액\r\n확인 합계\t5000');
  assert.throws(() => workbookSheetToTsv(workbook, '없음'), RangeError);
  assert.equal(sheetToTsv({ name: '빈 시트', rows: [] }), '');
});
