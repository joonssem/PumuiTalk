// 업무 모드 전환 제목·알림과 구매 요청 4단계 안내의 줄바꿈 규칙을 검증한다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { modeChangeNotice, modeTitle } from './mode-meta.ts';

test('업무 모드에 따라 문서 제목과 전환 알림을 구분한다', () => {
  assert.equal(modeTitle('purchase'), '품의톡 | 구매 요청');
  assert.equal(modeTitle('approval'), '품의톡 | 품의 관리');
  assert.equal(modeChangeNotice('purchase'), '구매 요청 화면으로 전환했습니다.');
  assert.equal(modeChangeNotice('approval'), '품의 관리 화면으로 전환했습니다.');
});

test('구매 요청 4단계 안내는 좁은 화면에서 가로로 넘치지 않도록 줄바꿈을 허용한다', () => {
  const css = fs.readFileSync(new URL('./styles.css', import.meta.url), 'utf8');
  const rule = css.match(/\.step-note\{[^}]+\}/)?.[0] ?? '';
  assert.ok(rule, '.step-note 규칙이 있어야 한다');
  assert.match(rule, /flex-wrap:\s*wrap/);
  assert.doesNotMatch(rule, /white-space:\s*nowrap/);
});

test('Vite 설정은 GitHub Pages 하위 경로에서도 동작하도록 상대 base 경로를 사용한다', () => {
  const config = fs.readFileSync(new URL('../../vite.config.ts', import.meta.url), 'utf8');
  assert.match(config, /base:\s*['"]\.\/['"]/);
});

test('index.html은 아이콘을 직접 지정해 정적 배포에서 /favicon.ico 요청 404를 만들지 않는다', () => {
  const html = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  const icon = html.match(/<link[^>]*rel="icon"[^>]*>/)?.[0];
  assert.ok(icon, '아이콘 링크');
  assert.doesNotMatch(icon, /href="\//, '절대 경로 아이콘은 하위 경로 배포에서 깨진다');
});
