import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
import { build } from 'vite';
import { fileURLToPath } from 'node:url';
import { buildApprovalXlsx } from '../../src/export/approval-xlsx.ts';

test('합성 XLSX를 메모리에서 열어 시트 순서와 셀 타입을 확인한다', async () => {
  const text = ['=1+1', '+1', '-1', '@SUM(A1)', 'https://example.test/?x=1', '미확인', '001', '두 줄\n둘째 줄'];
  const bytes = await buildApprovalXlsx({ sheets: [
    { name: '품의 품목', rows: [text, [0, null, 1250, Number.MAX_SAFE_INTEGER]] },
    { name: '합계', rows: [['합성 자료']] },
    { name: '검토 경고', rows: [] },
  ] });
  assert.ok(bytes instanceof Uint8Array);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes);
  assert.deepEqual(workbook.worksheets.map(sheet => sheet.name), ['품의 품목', '합계', '검토 경고']);
  const sheet = workbook.getWorksheet('품의 품목');
  text.forEach((value, index) => {
    const cell = sheet.getRow(1).getCell(index + 1);
    assert.equal(cell.type, ExcelJS.ValueType.String);
    assert.equal(cell.value, value);
  });
  assert.equal(sheet.getCell('A2').type, ExcelJS.ValueType.Number);
  assert.equal(sheet.getCell('A2').value, 0);
  assert.equal(sheet.getCell('B2').value, null);
  assert.equal(sheet.getCell('C2').value, 1250);
  assert.equal(sheet.getCell('D2').value, Number.MAX_SAFE_INTEGER);
});

test('잘못된 시트 이름과 유효하지 않은 숫자를 거부한다', async () => {
  await assert.rejects(buildApprovalXlsx({ sheets: [{ name: '잘못된/이름', rows: [] }] }));
  await assert.rejects(buildApprovalXlsx({ sheets: [{ name: '수치', rows: [[Infinity]] }] }));
  await assert.rejects(buildApprovalXlsx({ sheets: [{ name: '수치', rows: [[1.5]] }] }));
});

test('수식과 링크 객체가 유입되어도 셀로 기록하지 않는다', async () => {
  for (const value of [{ formula: '1+1' }, { text: '합성 링크', hyperlink: 'https://example.test/' }]) {
    await assert.rejects(buildApprovalXlsx({ sheets: [{ name: '품의 품목', rows: [[value]] }] }), /문자열/);
  }
});

test('다운로드 화면 없이 브라우저용 Vite 번들을 생성할 수 있다', async () => {
  const entry = fileURLToPath(new URL('../../src/export/approval-xlsx.ts', import.meta.url));
  const result = await build({ configFile: false, logLevel: 'silent',
    build: { write: false, lib: { entry, formats: ['es'] } } });
  const output = Array.isArray(result) ? result.flatMap(item => item.output) : result.output;
  const chunk = output.find(item => item.type === 'chunk' && item.isEntry);
  assert.ok(chunk?.exports.includes('buildApprovalXlsx'));
  assert.deepEqual(chunk.imports, []);
});
