#!/usr/bin/env node
// 젠투(쿨메신저) 수신 DB에서 TEST-PT4- 테스트 요청 하나만 읽기 전용으로 조회해 형식 정보만 출력한다.
// 절차와 금지 사항: docs/research/gentoo-message-verification.md
//
// 출력하지 않는 것: DB 경로, 제목·본문 원문, MessageKey·MemoID·SenderKey 원값, ReceiveDate 원값.
// 하지 않는 것: 쓰기, immutable, 체크포인트, journal_mode 변경, DB 파일 검색·복사, -wal/-shm 조작, 메시지 발송.
import { createHmac, randomBytes } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { parsePurchaseMessage } from '../../src/messenger/index.ts';

export const TEST_REQUEST_ID = /^TEST-PT4-[A-Za-z0-9._-]{1,55}$/;
export const REQUIRED_COLUMNS = ['MessageKey', 'MemoID', 'Title', 'MessageBody', 'MessageText', 'SenderKey', 'ReceiveDate'];
export const OPTIONAL_COLUMNS = ['Sender', 'FilePath', 'FileHost', 'CoolFile2SessionID', 'LinkURL'];
const TITLE = /^\s*([(\[{<（【［｛＜])\s*품의\s*([)\]}>）】］｝＞])/;

/** 경로·원문을 담지 않는 오류. code는 고정 문자열, sqliteCode는 SQLite 확장 오류 코드다. */
export class InspectError extends Error {
  constructor(code, message, exitCode = 1, sqliteCode = undefined) {
    super(message);
    this.code = code;
    this.exitCode = exitCode;
    this.sqliteCode = sqliteCode;
  }
}

function hasher(salt) {
  const key = salt ?? randomBytes(32).toString('hex');
  return {
    scope: salt === undefined ? 'run' : 'salt',
    // 키 비교용 HMAC-SHA256 앞 8자. 솔트가 없으면 이번 실행 안에서만 비교할 수 있다.
    hash: (value) => value === null || value === undefined ? null
      : createHmac('sha256', key).update(`${typeof value}:${String(value)}`).digest('hex').slice(0, 8),
  };
}

function valueShape(value) {
  if (value === null || value === undefined) return { type: 'null' };
  if (typeof value === 'bigint' || typeof value === 'number') {
    const digits = String(value).replace(/^-/, '').replace(/\..*$/, '').length;
    return { type: typeof value === 'bigint' || Number.isInteger(value) ? 'integer' : 'real', digits };
  }
  if (value instanceof Uint8Array) return { type: 'blob', length: value.length };
  const text = String(value);
  // 숫자는 9, 영문은 a로 바꿔 형식만 남긴다. 다른 문자는 그대로 두되 길이 40자로 자른다.
  const pattern = text.replace(/\d/g, '9').replace(/[A-Za-z]/g, 'a').replace(/[^\x20-\x7e]/g, '?').slice(0, 40);
  return { type: 'text', length: text.length, pattern };
}

function newlineKind(text) {
  const crlf = (text.match(/\r\n/g) ?? []).length;
  const lf = (text.match(/(?<!\r)\n/g) ?? []).length;
  const cr = (text.match(/\r(?!\n)/g) ?? []).length;
  const kinds = [crlf && 'crlf', lf && 'lf', cr && 'cr'].filter(Boolean);
  return kinds.length === 0 ? 'none' : kinds.length === 1 ? kinds[0] : 'mixed';
}

function markupKind(text) {
  if (/^\s*\{\\rtf/.test(text)) return 'rtf';
  if (/<\/?[a-z][a-z0-9]*(?:\s[^>]*)?>|&(?:nbsp|lt|gt|amp|quot);/i.test(text)) return 'html';
  return 'none';
}

const firstLine = (text) => text.replace(/\r\n?/g, '\n').split('\n')[0].trim();

function requestLineMatches(text, requestId) {
  return text.replace(/\r\n?/g, '\n').split('\n').some((line) => line.trim() === `요청번호: ${requestId}`);
}

function summarizeBody(value, requestId) {
  if (value === null || value === undefined) return { present: false };
  if (typeof value !== 'string') return { present: true, shape: valueShape(value) };
  const parsed = parsePurchaseMessage(value);
  const endHash = parsed.status === 'not-purchase' ? null
    : /\[끝\] 품목 \d+개 · 확인값 ([0-9a-f]{8})\s*$/.exec(value.trimEnd())?.[1] ?? null;
  return {
    present: true,
    length: value.length,
    lineCount: value.replace(/\r\n?/g, '\n').split('\n').length,
    newline: newlineKind(value),
    markup: markupKind(value),
    trailingWhitespace: /\s$/.test(value),
    requestIdLine: requestLineMatches(value, requestId),
    parse: {
      status: parsed.status,
      reasons: parsed.status === 'review' ? parsed.reasons.map((r) => r.code) : [],
      itemCount: parsed.status === 'not-purchase' || !parsed.message ? null
        : parsed.message.budgets.reduce((sum, budget) => sum + budget.items.length, 0),
      requestIdMatches: parsed.status !== 'not-purchase' && parsed.message ? parsed.message.requestId === requestId : null,
    },
    // V1 끝 줄의 확인값(내용 해시)은 원문이 아니며 K3 비교에 쓴다.
    v1Checksum: endHash,
  };
}

function summarizeTitle(title, bodies) {
  if (title === null || title === undefined || String(title).trim() === '') return { state: 'empty' };
  if (typeof title !== 'string') return { state: 'other', shape: valueShape(title) };
  const match = TITLE.exec(title);
  const sameAs = {};
  for (const [column, body] of Object.entries(bodies)) {
    sameAs[column] = typeof body === 'string' ? firstLine(body) === title.trim() : null;
  }
  return {
    state: match ? 'purchase-title' : 'other',
    bracket: match ? `${match[1]}${match[2]}` : null,
    length: title.length,
    newline: newlineKind(title),
    sameAsBodyFirstLine: sameAs,
  };
}

/** ReceiveDate를 손으로 적은 발신 시각과 비교한다. 원값은 내보내지 않는다. */
function dateDifference(value, sentAt) {
  if (!sentAt) return null;
  const sent = Date.parse(sentAt);
  if (Number.isNaN(sent)) return null;
  const seconds = (ms) => Math.round((ms - sent) / 1000);
  if (typeof value === 'bigint' || typeof value === 'number') {
    const n = Number(value);
    return { asEpochSeconds: seconds(n * 1000), asEpochMilliseconds: seconds(n) };
  }
  if (typeof value === 'string') {
    const iso = value.trim().replace(' ', 'T');
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?/.test(iso)) return { unrecognized: true };
    const hasZone = /(Z|[+-]\d{2}:?\d{2})$/.test(iso);
    if (hasZone) return { withZone: seconds(Date.parse(iso)) };
    return { asUtc: seconds(Date.parse(`${iso}Z`)), asKst: seconds(Date.parse(`${iso}+09:00`)) };
  }
  return { unrecognized: true };
}

function sqliteFailure(code, message, error) {
  return new InspectError(code, message, 1, typeof error?.errcode === 'number' ? error.errcode : undefined);
}

/**
 * 지정한 DB에서 요청번호 줄이 정확히 일치하는 테스트 메시지만 조회해 형식 보고서를 만든다.
 * @param {{ dbPath: string, requestId: string, hashSalt?: string, sentAt?: string }} options
 */
export function inspectTestMessage({ dbPath, requestId, hashSalt, sentAt }) {
  if (typeof requestId !== 'string' || !TEST_REQUEST_ID.test(requestId)) {
    throw new InspectError('invalid-request-id', '요청번호는 TEST-PT4-로 시작하고 영문·숫자·. _ -만 써야 합니다(최대 64자).', 2);
  }
  if (typeof dbPath !== 'string' || dbPath.trim() === '') {
    throw new InspectError('missing-db', 'DB 경로를 --db로 지정해 주세요.', 2);
  }
  if (extname(dbPath).toLowerCase() !== '.udb') {
    throw new InspectError('invalid-db', '지정한 파일이 .udb가 아닙니다.', 2);
  }
  const absolute = resolve(dbPath);
  if (!existsSync(absolute) || !statSync(absolute).isFile()) {
    throw new InspectError('db-not-found', '지정한 DB 파일을 찾을 수 없습니다.');
  }
  const { scope, hash } = hasher(hashSalt);
  const walPresentBefore = existsSync(`${absolute}-wal`);
  const shmPresentBefore = existsSync(`${absolute}-shm`);

  const uri = pathToFileURL(absolute);
  uri.searchParams.set('mode', 'ro');
  let db;
  try {
    db = new DatabaseSync(uri.href, { readOnly: true });
  } catch (error) {
    throw sqliteFailure('open-failed', '읽기 전용으로 DB를 열지 못했습니다.', error);
  }
  try {
    let queryOnly;
    try {
      db.exec('PRAGMA query_only = ON');
      queryOnly = Number(db.prepare('PRAGMA query_only').get().query_only);
    } catch (error) {
      throw sqliteFailure('query-only-failed', 'query_only를 설정하지 못했습니다.', error);
    }
    if (queryOnly !== 1) throw new InspectError('query-only-failed', 'query_only가 켜지지 않아 중단했습니다.');

    let columns;
    try {
      columns = db.prepare('PRAGMA table_info(tbl_recv)').all().map((row) => row.name);
    } catch (error) {
      throw sqliteFailure('schema-read-failed', 'tbl_recv 스키마를 읽지 못했습니다.', error);
    }
    const missing = REQUIRED_COLUMNS.filter((name) => !columns.includes(name));
    if (columns.length === 0) throw new InspectError('schema-mismatch', 'tbl_recv 테이블이 없습니다.');
    if (missing.length > 0) {
      const error = new InspectError('schema-mismatch', `tbl_recv 필수 컬럼이 없습니다: ${missing.join(', ')}`);
      error.missingColumns = missing;
      throw error;
    }

    // 요청번호 줄이 정확히 있는 행만 바인딩 조회한다. 줄 경계(LF/CR/본문 끝)까지 맞춰 -01과 -010을 구분한다.
    const line = `요청번호: ${requestId}`;
    const condition = (column) => `(
      instr(COALESCE(${column}, ''), ?1 || char(10)) > 0
      OR instr(COALESCE(${column}, ''), ?1 || char(13)) > 0
      OR substr(COALESCE(${column}, ''), -length(?1)) = ?1)`;
    let rows;
    try {
      rows = db.prepare(`
        SELECT MessageKey, MemoID, Title, MessageBody, MessageText, SenderKey, ReceiveDate,
               typeof(ReceiveDate) AS receiveDateType
        FROM tbl_recv
        WHERE ${condition('MessageText')} OR ${condition('MessageBody')}
      `).all(line);
    } catch (error) {
      throw sqliteFailure('query-failed', '테스트 메시지를 조회하지 못했습니다.', error);
    }
    // SQL에서 걸린 행 중 요청번호 줄이 줄 단위로 정확히 같은 행만 남긴다(앞부분 일치 제외).
    const exact = rows.filter((row) => [row.MessageText, row.MessageBody]
      .some((value) => typeof value === 'string' && requestLineMatches(value, requestId)));

    return {
      tool: 'inspect-test-message',
      version: 1,
      requestId,
      connection: { uriMode: 'ro', immutable: false, queryOnly },
      files: { walPresentBefore, shmPresentBefore },
      schema: {
        requiredColumnsPresent: true,
        missingOptionalColumns: OPTIONAL_COLUMNS.filter((name) => !columns.includes(name)),
      },
      hashScope: scope,
      matchCount: exact.length,
      rows: exact.map((row, index) => {
        const bodies = { MessageBody: row.MessageBody, MessageText: row.MessageText };
        return {
          index,
          title: summarizeTitle(row.Title, bodies),
          bodies: {
            MessageBody: summarizeBody(row.MessageBody, requestId),
            MessageText: summarizeBody(row.MessageText, requestId),
            identical: row.MessageBody === row.MessageText,
          },
          receiveDate: { sqliteType: row.receiveDateType, shape: valueShape(row.ReceiveDate), differenceSeconds: dateDifference(row.ReceiveDate, sentAt) },
          keys: {
            messageKey: { shape: valueShape(row.MessageKey), hash: hash(row.MessageKey) },
            memoId: { shape: valueShape(row.MemoID), hash: hash(row.MemoID) },
            senderKeyHash: hash(row.SenderKey),
          },
        };
      }),
    };
  } finally {
    db.close();
  }
}

export function parseArgs(argv) {
  const options = {};
  const names = { '--db': 'dbPath', '--request-id': 'requestId', '--hash-salt': 'hashSalt', '--sent-at': 'sentAt' };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') return { help: true };
    const [flag, inline] = arg.includes('=') ? [arg.slice(0, arg.indexOf('=')), arg.slice(arg.indexOf('=') + 1)] : [arg, undefined];
    const key = names[flag];
    if (!key) throw new InspectError('invalid-argument', '알 수 없는 인자가 있습니다. --help를 참고하세요.', 2);
    const value = inline ?? argv[++i];
    if (value === undefined) throw new InspectError('invalid-argument', `${flag} 값이 없습니다.`, 2);
    options[key] = value;
  }
  return options;
}

export const USAGE = `사용법: node scripts/gentoo/inspect-test-message.mjs --db <사용자 지정 .udb> --request-id TEST-PT4-<식별자> [--hash-salt <값>] [--sent-at <ISO 시각>]
  --db          읽기 전용으로 열 .udb 파일. 자동 검색하지 않으며 직접 지정해야 합니다.
  --request-id  조회할 테스트 요청번호(TEST-PT4- 접두어). 요청번호 줄이 정확히 일치하는 행만 조회합니다.
  --hash-salt   키 비교용 HMAC 솔트. 실행 사이(예: DB 교체 전후)에 해시를 비교하려면 같은 값을 쓰세요.
                셸 기록에 남지 않도록 환경 변수 PUMUITALK_HASH_SALT를 써도 됩니다.
  --sent-at     손으로 적은 발신 시각(예: 2026-12-01T09:00:00+09:00). ReceiveDate와의 차이(초)만 출력합니다.
출력은 JSON이며 경로·원문·원 키·ReceiveDate 원값을 포함하지 않습니다.`;

export function main(argv = process.argv.slice(2), io = { stdout: process.stdout, stderr: process.stderr, env: process.env }) {
  try {
    const options = parseArgs(argv);
    if (options.help) { io.stdout.write(`${USAGE}\n`); return 0; }
    if (options.hashSalt === undefined && io.env.PUMUITALK_HASH_SALT) options.hashSalt = io.env.PUMUITALK_HASH_SALT;
    const report = inspectTestMessage(options);
    io.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return report.matchCount > 0 ? 0 : 3;
  } catch (error) {
    if (error instanceof InspectError) {
      const payload = { error: error.code, message: error.message };
      if (error.sqliteCode !== undefined) payload.sqliteCode = error.sqliteCode;
      if (error.missingColumns) payload.missingColumns = error.missingColumns;
      io.stderr.write(`${JSON.stringify(payload)}\n`);
      return error.exitCode;
    }
    // 예상하지 못한 오류도 메시지(경로가 들어 있을 수 있음)는 내보내지 않는다.
    io.stderr.write(`${JSON.stringify({ error: 'unexpected', message: '예상하지 못한 오류로 중단했습니다.', name: error?.name ?? 'Error' })}\n`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = main();
}
