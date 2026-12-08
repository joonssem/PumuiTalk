import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { buildPurchaseMessage } from '../../messenger/index.ts';
import { createManualItem } from '../purchase-request/model.ts';

test('합성 수신 목록에 상태를 구분하고 상세에서 원문을 텍스트로 표시한다', async () => {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, ws: false }, appType: 'custom' });
  try {
    const { ApprovalManagement, ExportIssues } = await server.ssrLoadModule('/src/pages/approval-management/ApprovalManagement.tsx');
    const item = { ...createManualItem('yes24', '<합성 도서>'), budgetId: 'budget', budgetName: '합성 예산', shippingGroupId: 'ship-a' };
    const second = { ...createManualItem('yes24', '합성 도서 2'), shippingGroupId: 'ship-b' };
    const group = { shop: 'yes24', freeShippingThreshold: null, expectedFee: null, confirmedAt: null };
    const built = buildPurchaseMessage({ purpose: '합성 요청', requestId: 'TEST-PT5-01', items: [item, second], shippingGroups: [
      { ...group, id: 'ship-a', itemIds: [item.id], seller: '합성 업체 A', displayedFee: 0, confirmedFee: 0, budgetId: 'budget' },
      { ...group, id: 'ship-b', itemIds: [second.id], seller: null, displayedFee: 3000, confirmedFee: null, budgetId: null },
    ] });
    assert.ok(built.ok);
    const record = (messageKey, title, body, receivedAt = null) => ({
      message: { sourceId: 'synthetic', messageKey, title, body }, receivedAt,
    });
    const html = renderToStaticMarkup(React.createElement(ApprovalManagement, { messages: [
      record('first', '(품의) 합성 요청', built.text),
      record('repeat', '(품의) 합성 요청', built.text, '2026-01-01T00:00:00Z'),
      record('review', null, built.text),
      record('first', '(품의) 같은 키', built.text),
      record('general', '합성 일반 제목', '합성 일반 본문'),
    ] }));
    for (const label of ['신규', '재전송', '검토 필요', '수신 시각 미확인', '수신 원문', '파싱 결과', '합성 예산', '내보내기 검토']) {
      assert.ok(html.includes(label), label);
    }
    assert.match(html, /&lt;합성 도서&gt;/);
    assert.match(html, /type="checkbox"/);
    assert.match(html, /처리 0\/2개/);
    assert.match(html, /내보내기 선택/);
    assert.match(html, /처리 완료/);
    assert.match(html, /미처리/);
    assert.match(html, /현재 장바구니와 대조/);
    assert.match(html, /아직 대조하지 않음/);
    assert.match(html, /<h2 [^>]*tabindex="-1"[^>]*>\(품의\) 합성 요청/);
    assert.match(html, /G1.*합성 업체 A.*확정 0원.*부담 예산 합성 예산/);
    assert.match(html, /G2.*미확인.*참고 3,000원.*부담 예산 미지정/);
    assert.doesNotMatch(html, /같은 키|합성 일반 제목|합성 일반 본문/);
    const review = renderToStaticMarkup(React.createElement(ApprovalManagement, { messages: [record('review', null, built.text)] }));
    assert.match(review, /제목이 비어 있어/);
    assert.match(review, /검토 내용 확인/);
    const sources = [
      { versionId: 'first', requestId: 'TEST-PT5-01', receivedAt: '미확인', title: '합성 첫 요청' },
      { versionId: 'repeat', requestId: 'TEST-PT5-01', receivedAt: '2026-01-01T00:00:00Z', title: '합성 재전송' },
    ];
    const issueMarkup = issues => renderToStaticMarkup(React.createElement(ExportIssues, {
      label: '합성 확인 사항', issues, sources, onOpen() {},
    }));
    const warning = issueMarkup([{ versionId: 'repeat', requestId: 'TEST-PT5-01', detail: '합성 경고' }]);
    assert.match(warning, /출처 요청번호 TEST-PT5-01 · 수신 시각 2026-01-01T00:00:00Z/);
    assert.match(warning, /요청 열기 · 합성 재전송/);
    assert.doesNotMatch(warning, /합성 첫 요청/);
    const duplicate = issueMarkup([{ requestId: 'TEST-PT5-01', detail: '같은 요청번호의 여러 버전' }]);
    assert.equal((duplicate.match(/<button/g) ?? []).length, 2);
    assert.match(duplicate, /수신 시각 미확인/);
    const global = issueMarkup([{ detail: '선택 품목 없음' }]);
    assert.match(global, /출처 요청번호 해당 없음/);
    assert.doesNotMatch(global, /<button/);
  } finally {
    await server.close();
  }
});

test('품의 관리 품목 표는 안전한 http/https 링크만 새 탭 링크로 표시하고 위험 주소와 링크 없음을 구분한다', async () => {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, ws: false }, appType: 'custom' });
  try {
    const { ApprovalManagement, classifyProductUrl } = await server.ssrLoadModule('/src/pages/approval-management/ApprovalManagement.tsx');
    assert.equal(typeof classifyProductUrl, 'function', 'URL 안전 판별 함수가 있어야 한다');

    assert.deepEqual(classifyProductUrl('https://item.gmarket.co.kr/Item?goodscode=123456'), {
      status: 'safe', href: 'https://item.gmarket.co.kr/Item?goodscode=123456', host: 'item.gmarket.co.kr',
    });
    assert.deepEqual(classifyProductUrl('http://www.11st.co.kr/products/456?a=1&b=2#top'), {
      status: 'safe', href: 'http://www.11st.co.kr/products/456?a=1&b=2#top', host: 'www.11st.co.kr',
    });
    for (const empty of [null, '', '   ']) {
      assert.deepEqual(classifyProductUrl(empty), { status: 'none' });
    }
    for (const bad of [
      'javascript:alert(1)',
      'data:text/html,<script>1</script>',
      'file:///C:/synthetic.txt',
      'https://user:secret@example.test/item/1',
      'https://user@example.test/item/1',
      'https://example.test/item\n1',
      'https://example.test/item\u00001',
      'https://example.test/item 1',
      'not-a-url',
    ]) {
      assert.deepEqual(classifyProductUrl(bad), { status: 'unsafe' }, bad);
    }

    const mk = (name, url) => ({ ...createManualItem('gmarket', name), budgetId: 'b1', budgetName: '합성 예산', productUrl: url });
    const built = buildPurchaseMessage({
      purpose: '합성 링크 표시 검증',
      requestId: 'TEST-PT5-LINK',
      items: [
        mk('합성 정상 상품', 'https://item.gmarket.co.kr/Item?goodscode=123456'),
        mk('합성 악성 스킴', 'javascript:alert(1)'),
        mk('합성 계정 포함', 'https://user:pw@example.test/item/2'),
        mk('합성 제어문자', 'https://example.test/item\n3'),
        mk('합성 미제공 상품', null),
      ],
      shippingGroups: [],
    });
    assert.ok(built.ok);
    const html = renderToStaticMarkup(React.createElement(ApprovalManagement, {
      messages: [{ message: { sourceId: 'synthetic', messageKey: 'm-link', title: '(품의) 합성 링크 표시 검증', body: built.text }, receivedAt: '2026-12-01T00:00:00Z' }],
    }));
    const table = html.match(/<table class="am-items"[\s\S]*?<\/table>/)?.[0] ?? '';
    assert.ok(table, '품목 표가 있어야 한다');
    // 안전한 링크 1개만 <a>로 렌더링되고 새 탭·noopener noreferrer와 품목별 접근 이름을 가진다.
    assert.equal((table.match(/<a /g) ?? []).length, 1);
    assert.match(table, /href="https:\/\/item\.gmarket\.co\.kr\/Item\?goodscode=123456"/);
    assert.match(table, /target="_blank" rel="noopener noreferrer"/);
    assert.match(table, /aria-label="1번 합성 정상 상품 상품 링크 열기 \(item\.gmarket\.co\.kr, 새 탭\)"/);
    // 위험한 주소 3건은 링크로 만들지 않고 확인 필요로 표시하며 원문 스킴/계정정보를 표에 노출하지 않는다.
    assert.doesNotMatch(table, /javascript:|user:pw|example\.test/);
    assert.equal((table.match(/링크 확인 필요/g) ?? []).length, 3);
    // 링크 없는 품목 1건은 링크 없음으로 표시한다.
    assert.equal((table.match(/링크 없음/g) ?? []).length, 1);
  } finally {
    await server.close();
  }
});

test('품의 관리는 품목 표를 원문 비교보다 앞에 두고, 정상은 접힘·검토/실패는 펼침·요청별 선택 수를 구분한다', async () => {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, ws: false }, appType: 'custom' });
  try {
    const { ApprovalManagement, RequestChips } = await server.ssrLoadModule('/src/pages/approval-management/ApprovalManagement.tsx');
    const item = {
      ...createManualItem('gmarket', '합성 우선 품목'),
      budgetId: 'b1', budgetName: '합성 예산',
      productUrl: 'https://item.gmarket.co.kr/Item?goodscode=777777',
    };
    const built = buildPurchaseMessage({ purpose: '합성 정상 요청', requestId: 'TEST-PT5-ORDER', items: [item], shippingGroups: [] });
    assert.ok(built.ok);

    // 1. 정상 요청: 품목 표가 원문 비교보다 먼저 나오고 원문 비교는 기본 접힘
    const normalHtml = renderToStaticMarkup(React.createElement(ApprovalManagement, {
      messages: [{ message: { sourceId: 's', messageKey: 'ok-1', title: '(품의) 합성 정상 요청', body: built.text }, receivedAt: '2026-12-01T00:00:00Z' }],
    }));
    const itemsPos = normalHtml.indexOf('class="am-items"');
    const comparePos = normalHtml.indexOf('class="am-compare"');
    assert.ok(itemsPos > 0 && comparePos > 0, '품목 표와 원문 비교가 모두 있어야 한다');
    assert.ok(itemsPos < comparePos, '정상 요청에서는 품목 표가 원문 비교보다 먼저 나와야 한다');
    assert.match(normalHtml, /<main class="am-page" aria-labelledby="/);
    assert.match(normalHtml, /<details class="am-compare">/);
    assert.doesNotMatch(normalHtml, /<details class="am-compare" open=""/);
    assert.match(normalHtml, /내보내기 선택은 이번 내보내기 작업용/);
    assert.match(normalHtml, /처리 완료는 이 브라우저에 저장됩니다/);
    // 에듀파인 입력용 두 버튼이 주 버튼으로 먼저 나오고, 표 복사·일반 Excel은 접힌 '기타 내보내기' 안에 있다. 선택 전에는 비활성 상태다.
    assert.match(normalHtml, /class="am-btn am-btn--primary"[^>]*>에듀파인 품목내역 Excel 저장</);
    assert.match(normalHtml, /class="am-btn am-btn--primary"[^>]*>기안문 본문 복사</);
    const others = normalHtml.match(/<details class="am-export-more"><summary>기타 내보내기 \(표 복사 · 일반 Excel\)<\/summary>(.*?)<\/details>/s);
    assert.ok(others, '기타 내보내기는 접혀 있어야 한다');
    assert.ok(normalHtml.indexOf('기안문 본문 복사') < others.index);
    assert.match(others[1], /class="am-btn"[^>]*>표\(TSV\) 복사</);
    assert.match(others[1], /class="am-btn"[^>]*>Excel 파일 저장</);
    // 접힌 곳을 열지 않아도 막힌 이유를 버튼에서 알 수 있다.
    const reasonId = normalHtml.match(/aria-describedby="([^"]+)"[^>]*>에듀파인 품목내역 Excel 저장</)?.[1];
    assert.ok(reasonId && normalHtml.includes(`id="${reasonId}"><p>내보낼 품목을 하나 이상 선택해 주세요.`));
    assert.match(normalHtml, /aria-disabled="true"[^>]*>기안문 본문 복사</);
    assert.ok(normalHtml.includes(built.text.split('\n')[0]), '원문 텍스트가 보존되어야 한다');

    // 2. 검토 필요 요청(제목 누락): 원문 비교가 기본 펼침, 검토 내용 확인 유지
    const reviewHtml = renderToStaticMarkup(React.createElement(ApprovalManagement, {
      messages: [{ message: { sourceId: 's', messageKey: 'rev-1', title: null, body: built.text }, receivedAt: '2026-12-01T00:00:00Z' }],
    }));
    assert.match(reviewHtml, /<details class="am-compare" open=""/);
    assert.match(reviewHtml, /검토 내용 확인/);

    // 2-2. 재전송 요청(같은 요청번호 다른 키): 재전송 칩·재전송 확인 유지
    const resendHtml = renderToStaticMarkup(React.createElement(ApprovalManagement, {
      messages: [
        { message: { sourceId: 's', messageKey: 'ok-1', title: '(품의) 합성 정상 요청', body: built.text }, receivedAt: '2026-12-01T00:00:00Z' },
        { message: { sourceId: 's', messageKey: 'ok-2', title: '(품의) 합성 정상 요청', body: built.text }, receivedAt: '2026-12-01T01:00:00Z' },
      ],
    }));
    assert.match(resendHtml, /재전송/);
    assert.match(resendHtml, /상품 링크 열기/);

    // 3. 파싱 실패(자유 형식): 원문 비교가 기본 펼침, 원문 보존
    const freeBody = '(품의) 합성 자유 형식 요청\n연필 10자루 부탁드립니다.';
    const failedHtml = renderToStaticMarkup(React.createElement(ApprovalManagement, {
      messages: [{ message: { sourceId: 's', messageKey: 'free-1', title: '(품의) 합성 자유 형식 요청', body: freeBody }, receivedAt: '2026-12-01T00:00:00Z' }],
    }));
    assert.match(failedHtml, /<details class="am-compare" open=""/);
    assert.match(failedHtml, /해석된 요청 정보가 없습니다/);
    assert.match(failedHtml, /연필 10자루 부탁드립니다\./);

    // 4. 요청별 내보내기 선택 수 칩 구분
    assert.equal(typeof RequestChips, 'function', 'RequestChips가 export되어야 한다');
    const fakeRequest = {
      versionId: 'v1',
      receivedAt: '2026-12-01T00:00:00Z',
      message: { sourceId: 's', messageKey: 'ok-1', title: '(품의) 합성 정상 요청', body: built.text },
      classified: {
        status: 'new', sourceId: 's', messageKey: 'ok-1', requestId: 'TEST-PT5-ORDER',
        checksum: 'abc', warnings: [], reviewReasons: [],
        parse: { status: 'parsed', text: built.text, message: built.message },
      },
    };
    const withSel = renderToStaticMarkup(React.createElement(RequestChips, { request: fakeRequest, completed: new Set(), selectedCount: 2 }));
    assert.match(withSel, /내보내기 선택 2개/);
    assert.match(withSel, /처리 0\/1개/);
    const noSel = renderToStaticMarkup(React.createElement(RequestChips, { request: fakeRequest, completed: new Set(), selectedCount: 0 }));
    assert.doesNotMatch(noSel, /내보내기 선택/);
  } finally {
    await server.close();
  }
});

test('품의 관리는 기본 빈 목록으로 시작하고 메시지 붙여넣기·작업 파일·브라우저 기록 비우기·합성 예시 분리를 제공한다', async () => {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, ws: false }, appType: 'custom' });
  try {
    const { ApprovalManagement } = await server.ssrLoadModule('/src/pages/approval-management/ApprovalManagement.tsx');
    const demo = [{
      message: { sourceId: 'demo', messageKey: 'd1', title: '(품의) 데모 전용 제목', body: '(품의) 데모 전용 제목\n합성' },
      receivedAt: '2026-12-01T00:00:00Z',
    }];
    const html = renderToStaticMarkup(React.createElement(ApprovalManagement, { demoMessages: demo }));
    assert.match(html, /표시할 수신 품의가 없습니다/);
    assert.doesNotMatch(html, /데모 전용 제목/);
    assert.match(html, /쿨메신저 메시지 붙여넣기/);
    assert.match(html, />목록에 추가<\/button>/);
    assert.match(html, />작업 파일 열기<\/button>/);
    assert.match(html, />작업 파일 저장<\/button>/);
    assert.match(html, />이 브라우저 기록 비우기<\/button>/);
    assert.match(html, />합성 예시 불러오기<\/button>/);
  } finally {
    await server.close();
  }
});

test('숨김 작업 파일 입력칸은 Tab 순서와 접근성 트리에서 빠지고 버튼이 접근 이름을 맡는다', async () => {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, ws: false }, appType: 'custom' });
  try {
    const { ApprovalManagement } = await server.ssrLoadModule('/src/pages/approval-management/ApprovalManagement.tsx');
    const html = renderToStaticMarkup(React.createElement(ApprovalManagement, {}));
    const input = html.match(/<input[^>]*type="file"[^>]*>/)?.[0];
    assert.ok(input, '파일 입력칸');
    assert.match(input, /tabindex="-1"/);
    assert.match(input, /aria-hidden="true"/);
    assert.doesNotMatch(input, /aria-label=/);
    assert.match(html, />작업 파일 열기<\/button>/);
  } finally {
    await server.close();
  }
});

test('작업 파일을 불러온 뒤 첫 품의 요청 상세로 포커스를 옮길 대상을 정한다', async () => {
  const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, ws: false }, appType: 'custom' });
  try {
    const { firstWorkspaceVersionId } = await server.ssrLoadModule('/src/pages/approval-management/ApprovalManagement.tsx');
    assert.equal(firstWorkspaceVersionId([]), null);
    assert.equal(firstWorkspaceVersionId([
      { message: { sourceId: 'synthetic', messageKey: 'k1', title: '(품의) 합성', body: '합성' }, receivedAt: null },
      { message: { sourceId: 'synthetic', messageKey: 'k2', title: '(품의) 합성 2', body: '합성' }, receivedAt: null },
    ]), JSON.stringify(['synthetic', 'k1']));
  } finally {
    await server.close();
  }
});
