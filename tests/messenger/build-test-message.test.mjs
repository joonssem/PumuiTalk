import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { parsePurchaseMessage } from '../../src/messenger/index.ts';

const script = fileURLToPath(new URL('../../scripts/gentoo/build-test-message.mjs', import.meta.url));
const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });

test('합성 프로필의 UTF-8 stdout을 V1으로 다시 파싱한다', () => {
  for (const [profile, count] of [['C1', 2], ['C2', 2], ['C3', 2], ['C4', 1], ['C5', 30], ['C6', 3]]) {
    const requestId = 'TEST-PT4-20261201-' + profile.slice(1).padStart(2, '0');
    const result = run(profile, requestId);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    assert.ok(result.stdout.split('\n')[0].includes(requestId), '압축 본문을 제목으로 한정할 테스트 식별자가 첫 줄에 있어야 한다');
    const parsed = parsePurchaseMessage(result.stdout);
    assert.equal(parsed.status, 'parsed', profile);
    assert.equal(parsed.message.requestId, requestId);
    const items = parsed.message.budgets.flatMap(budget => budget.items);
    assert.equal(items.length, count, profile);
    if (profile === 'C4') assert.equal(items[0].option, '첫 줄\n둘째 줄 \\ "인용" 😀　전각 공백');
    if (profile === 'C5') assert.ok(result.stdout.length >= 4000);
    if (profile === 'C6') {
      for (const item of items) {
        assert.ok(item.productUrl.length >= 150);
        const url = new URL(item.productUrl);
        assert.equal(url.hostname, 'example.test');
        assert.match(item.productUrl, /\?.*&.*#/);
      }
    }
  }
});

test('미지원 케이스나 잘못된 요청번호를 거부하고 stdout을 비워 둔다', () => {
  for (const args of [[], ['C1'], ['C1', 'REQ-1'], ['C1', 'TEST-PT4-'], ['C1', 'TEST-PT4-한글'],
    ['C1', 'TEST-PT4-1\n'], ['C1', 'TEST-PT4-' + 'A'.repeat(56)], ['C7', 'TEST-PT4-07'],
    ['__proto__', 'TEST-PT4-1'], ['C1', 'TEST-PT4-1', 'extra']]) {
    const result = run(...args);
    assert.notEqual(result.status, 0);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /사용법/);
  }
});
