// 합성 품의 메시지와 URL로 붙여넣기 접수 및 작업 파일(JSON v1) 저장·복구 계약을 검증한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPurchaseMessage } from '../../messenger/index.ts';
import { createManualItem } from '../purchase-request/model.ts';
import {
  createPastedMessageEntry, parseApprovalWorkspace, serializeApprovalWorkspace, workspaceFilename,
} from './workspace-file.ts';

test('붙여넣기 메시지는 빈 본문을 거부하고 제목 생략 시 첫 줄을 사용하며 본문을 보존한다', () => {
  assert.equal(createPastedMessageEntry('   \n  ', '', '2026-12-01T00:00:00.000Z', 'p1').ok, false);
  const body = '(품의) 합성 수업 물품\n품의톡 형식: V1\n요청번호: PT-SYNTH-1';
  const autoTitle = createPastedMessageEntry(body, '', '2026-12-01T00:00:00.000Z', 'p1');
  assert.equal(autoTitle.ok, true);
  assert.equal(autoTitle.entry.message.sourceId, 'pasted');
  assert.equal(autoTitle.entry.message.messageKey, 'p1');
  assert.equal(autoTitle.entry.message.title, '(품의) 합성 수업 물품');
  assert.equal(autoTitle.entry.message.body, body);

  const customTitle = createPastedMessageEntry(body, '직접 적은 제목', '2026-12-01T00:00:00.000Z', 'p2');
  assert.equal(customTitle.ok, true);
  assert.equal(customTitle.entry.message.title, '직접 적은 제목');
});

test('작업 파일(JSON v1)은 접수 메시지·검토 확인·처리 완료·내보내기 선택을 손실 없이 왕복한다', () => {
  const item = {
    ...createManualItem('gmarket', '합성 공책'),
    budgetId: 'b1', budgetName: '합성 예산',
    productUrl: 'https://item.gmarket.co.kr/Item?goodscode=123456',
  };
  const built = buildPurchaseMessage({ purpose: '합성 작업 파일', requestId: 'PT-FILE-1', items: [item], shippingGroups: [] });
  assert.ok(built.ok);
  const input = {
    savedAt: '2026-12-01T04:00:00.000Z',
    messages: [{ message: { sourceId: 'pasted', messageKey: 'm1', title: '(품의) 합성 작업 파일', body: built.text }, receivedAt: '2026-12-01T03:00:00.000Z' }],
    selections: [{ versionId: '["pasted","m1"]', itemNumbers: [1] }],
    decisions: [{ versionId: '["pasted","m1"]', reviewConfirmed: true, resendConfirmed: false }],
    completedKeys: ['["[\\"pasted\\",\\"m1\\"]","abc",1]'],
  };
  const json = serializeApprovalWorkspace(input);
  const parsed = parseApprovalWorkspace(json);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.workspace.version, 1);
  assert.deepEqual(parsed.workspace.messages, input.messages);
  assert.deepEqual(parsed.workspace.selections, input.selections);
  assert.deepEqual(parsed.workspace.decisions, input.decisions);
  assert.deepEqual(parsed.workspace.completedKeys, input.completedKeys);
});

test('손상된 JSON·잘못된 형식·미래 버전·과대 크기의 작업 파일은 거부한다', () => {
  assert.equal(parseApprovalWorkspace('{손상').ok, false);
  assert.equal(parseApprovalWorkspace(JSON.stringify({ format: 'other', version: 1 })).ok, false);
  const future = parseApprovalWorkspace(JSON.stringify({
    format: 'pumuitalk-approval-workspace', version: 2, savedAt: '2026-12-01T00:00:00Z',
    messages: [], selections: [], decisions: [], completedKeys: [],
  }));
  assert.equal(future.ok, false);
  assert.equal(future.code, 'unsupported-version');
  const huge = parseApprovalWorkspace('x'.repeat(10 * 1024 * 1024 + 1));
  assert.equal(huge.ok, false);
  assert.equal(huge.code, 'too-large');
  assert.match(workspaceFilename(new Date('2026-12-01T04:05:06.000Z')), /^품의작업_2026-12-01_130506\.json$/);
});

test('담당자의 금액·배송비 확인을 작업 파일로 옮기고, 없는 옛 파일도 열며 잘못된 값은 거부한다', () => {
  const base = { savedAt: '2026-12-08T00:00:00Z', messages: [], selections: [], decisions: [], completedKeys: [] };
  const confirmations = { items: [{ versionId: 'v', itemNumber: 1, quantity: 2, amount: 1000 }], shipping: [{ versionId: 'v', key: 'group:G1', fee: 0 }] };
  const opened = parseApprovalWorkspace(serializeApprovalWorkspace({ ...base, confirmations }));
  assert.ok(opened.ok);
  assert.deepEqual(opened.workspace.confirmations, confirmations);
  const old = parseApprovalWorkspace(serializeApprovalWorkspace(base));
  assert.ok(old.ok && old.workspace.confirmations === undefined);
  for (const bad of [null, [], { items: [], shipping: [{ versionId: 'v', key: 'k', fee: -1 }] }, { items: [{ versionId: 'v', itemNumber: 1, quantity: 0, amount: 1 }], shipping: [] }]) {
    const file = JSON.stringify({ ...JSON.parse(serializeApprovalWorkspace(base)), confirmations: bad });
    assert.equal(parseApprovalWorkspace(file).code, 'corrupt');
  }
});
