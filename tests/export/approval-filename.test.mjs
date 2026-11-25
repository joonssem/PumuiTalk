import assert from 'node:assert/strict';
import test from 'node:test';
import { approvalExportFilename } from '../../src/export/approval-filename.ts';

test('품의 자료 파일명은 한국 시간과 초를 사용한다', () => {
  assert.equal(approvalExportFilename(new Date('2026-11-24T04:50:12Z')), '품의톡_품의자료_20261124_135012.xlsx');
  assert.equal(approvalExportFilename(new Date('2026-12-31T15:00:00Z')), '품의톡_품의자료_20270101_000000.xlsx');
});
