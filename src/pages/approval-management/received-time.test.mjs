// 합성 시각으로 품의 관리 화면의 수신 시각 표기(한국 표준시, 오전/오후 12시간제)를 검증한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { formatReceivedTime } from './received-time.ts';

test('수신 시각을 한국 표준시 YYYY-MM-DD 오전/오후 hh:mm으로 표기한다', () => {
  assert.equal(formatReceivedTime('2026-01-15T09:15:00+09:00'), '2026-01-15 오전 09:15');
  assert.equal(formatReceivedTime('2026-01-15T00:15:00Z'), '2026-01-15 오전 09:15');
  assert.equal(formatReceivedTime('2026-01-15T13:05:59+09:00'), '2026-01-15 오후 01:05');
  assert.equal(formatReceivedTime('2026-01-15T12:00:00+09:00'), '2026-01-15 오후 12:00');
  assert.equal(formatReceivedTime('2026-01-15T00:30:00+09:00'), '2026-01-15 오전 12:30');
  assert.equal(formatReceivedTime('2026-12-31T15:30:00Z'), '2027-01-01 오전 12:30');
});

test('비었거나 해석할 수 없는 수신 시각은 미확인으로 둔다', () => {
  for (const value of [null, undefined, '', '   ', '어제 오후', 'not-a-date']) {
    assert.equal(formatReceivedTime(value), '미확인');
  }
});
