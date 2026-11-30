// 합성 임시 SQLite DB에서만 실행한다. 운영 젠투 DB나 실제 메시지는 사용하지 않는다.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { brotliCompressSync, deflateSync } from 'node:zlib';
import { inspectTestMessage, main } from '../../../scripts/gentoo/inspect-test-message.mjs';
import { buildPurchaseMessage } from '../../../src/messenger/index.ts';

const SCRIPT = resolve('scripts/gentoo/inspect-test-message.mjs');
const REQUEST = 'TEST-PT4-20261201-01';
const SECRET_KEY = 987654321012n;
const SECRET_SENDER = 'sender-합성-비밀키';
const PRIVATE_CHAT = '합성 일반 대화: 개인 일정 이야기';

function v1(requestId, productName = '합성 연필', purpose = '합성 테스트') {
  const item = {
    id: 'i1', importBatchId: 'b', shop: 'gmarket', seller: '합성상사', productId: null, productName,
    option: null, productUrl: 'https://example.test/p?a=1&b=2', quantity: 2, unit: '개', selected: true,
    originalUnitPrice: null, discountedUnitPrice: 500, displayedOriginalAmount: null, displayedPayableAmount: 1000,
    discountAmount: null, calculatedAmount: 1000, priceSource: 'line-total', priceVerified: true, shippingGroupId: null,
    displayedShippingFee: null, shippingType: 'unknown', freeShippingThreshold: null, shippingFeeConfirmed: false,
    budgetId: null, budgetName: null, purpose: null, parentItemId: null, importedAt: 'x', parserVersion: 't',
    warnings: [], sourceEvidence: [], userVerified: false,
  };
  const built = buildPurchaseMessage({ purpose, requestId, items: [item], shippingGroups: [] });
  assert.equal(built.ok, true);
  return built.text;
}

const COLUMNS = `MessageKey INTEGER PRIMARY KEY, MemoID TEXT, Title TEXT, MessageBody TEXT, MessageText TEXT,
  Sender TEXT, SenderKey TEXT, ReceiveDate TEXT, FilePath TEXT, FileHost TEXT, CoolFile2SessionID TEXT, LinkURL TEXT`;

function syntheticDb({ wal = false, columns = COLUMNS, rows = defaultRows() } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'pumuitalk-inspect-'));
  const dbPath = join(directory, '합성 수신함.udb');
  const writer = new DatabaseSync(dbPath);
  if (wal) writer.exec('PRAGMA journal_mode = WAL');
  writer.exec(`CREATE TABLE tbl_recv (${columns})`);
  const names = columns.split(',').map((part) => part.trim().split(/\s+/)[0]);
  const insert = writer.prepare(`INSERT INTO tbl_recv (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`);
  for (const row of rows) insert.run(...names.map((name) => row[name] ?? null));
  return { directory, dbPath, writer, insert, names, cleanup: () => { writer.close(); rmSync(directory, { recursive: true, force: true }); } };
}

function defaultRows() {
  const text = v1(REQUEST);
  return [
    {
      MessageKey: SECRET_KEY, MemoID: 'memo-합성-001', Title: text.split('\n')[0],
      MessageBody: `<html><body>${text.replace(/\n/g, '<br>')}</body></html>`,
      MessageText: text.replace(/\n/g, '\r\n'), Sender: '합성 발신자', SenderKey: SECRET_SENDER,
      ReceiveDate: '2026-12-01 09:00:05',
    },
    // 요청번호 앞부분만 같은 다른 테스트 메시지는 제외되어야 한다.
    { MessageKey: 2n, MemoID: 'memo-2', Title: '(품의) 합성 테스트', MessageText: v1(`${REQUEST}0`), SenderKey: 'k2', ReceiveDate: '2026-12-01 09:01:00' },
    // 일반 대화는 조회 조건에 걸리지 않아야 한다.
    { MessageKey: 3n, MemoID: 'memo-3', Title: '일반 제목', MessageText: PRIVATE_CHAT, MessageBody: PRIVATE_CHAT, SenderKey: 'k3', ReceiveDate: '2026-12-01 09:02:00' },
  ];
}

const sha = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const runCli = (args, env = {}) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env: { ...process.env, ...env } });

test('reports only format facts for the exactly matching test message', () => {
  const db = syntheticDb();
  try {
    const report = inspectTestMessage({ dbPath: db.dbPath, requestId: REQUEST, hashSalt: 'salt', sentAt: '2026-12-01T09:00:00+09:00' });
    assert.deepEqual(report.connection, { uriMode: 'ro', immutable: false, queryOnly: 1 });
    assert.equal(report.schema.requiredColumnsPresent, true);
    assert.deepEqual(report.schema.missingOptionalColumns, []);
    assert.equal(report.matchCount, 1);
    const [row] = report.rows;
    assert.equal(row.title.state, 'purchase-title');
    assert.equal(row.title.bracket, '()');
    assert.deepEqual(row.title.sameAsBodyFirstLine, { MessageBody: false, MessageText: true });
    assert.equal(row.bodies.MessageText.newline, 'crlf');
    assert.equal(row.bodies.MessageText.markup, 'none');
    assert.equal(row.bodies.MessageText.parse.status, 'parsed');
    assert.equal(row.bodies.MessageText.parse.requestIdMatches, true);
    assert.match(row.bodies.MessageText.v1Checksum, /^[0-9a-f]{8}$/);
    assert.equal(row.bodies.MessageBody.markup, 'html');
    assert.equal(row.bodies.MessageBody.newline, 'none');
    assert.notEqual(row.bodies.MessageBody.parse.status, 'parsed');
    assert.equal(row.bodies.identical, false);
    assert.deepEqual(row.receiveDate.shape, { type: 'text', length: 19, pattern: '9999-99-99 99:99:99' });
    assert.equal(row.receiveDate.sqliteType, 'text');
    assert.deepEqual(row.receiveDate.differenceSeconds, { asUtc: 32405, asKst: 5 });
    assert.deepEqual(row.keys.messageKey.shape, { type: 'integer', digits: 12 });
    assert.match(row.keys.messageKey.hash, /^[0-9a-f]{8}$/);
    assert.equal(report.hashScope, 'salt');
  } finally {
    db.cleanup();
  }
});

test('output never contains the path, raw text, raw keys or the raw receive date', () => {
  const db = syntheticDb();
  try {
    const result = runCli(['--db', db.dbPath, '--request-id', REQUEST, '--hash-salt', 'salt']);
    assert.equal(result.status, 0, result.stderr);
    const output = result.stdout + result.stderr;
    for (const secret of [db.dbPath, db.directory, '합성 수신함', '합성 연필', '합성상사', '합성 발신자', SECRET_SENDER,
      String(SECRET_KEY), 'memo-합성-001', '2026-12-01 09:00:05', PRIVATE_CHAT, 'example.test']) {
      assert.ok(!output.includes(secret), `leaked: ${secret}`);
    }
    assert.equal(JSON.parse(result.stdout).matchCount, 1);
  } finally {
    db.cleanup();
  }
});

test('the database file is unchanged and no checkpoint happens on a WAL database with a live writer', () => {
  const db = syntheticDb({ wal: true });
  try {
    // 쓰기 연결이 열린 상태에서 새 행을 커밋해 WAL에만 있게 한다.
    const text = v1('TEST-PT4-20261201-10');
    db.insert.run(...db.names.map((name) => ({ MessageKey: 10n, MemoID: 'm10', Title: text.split('\n')[0], MessageText: text, SenderKey: 'k10', ReceiveDate: '2026-12-01 10:00:00' })[name] ?? null));
    assert.ok(existsSync(`${db.dbPath}-wal`));
    const before = { main: sha(db.dbPath), wal: sha(`${db.dbPath}-wal`), walSize: statSync(`${db.dbPath}-wal`).size };
    const report = inspectTestMessage({ dbPath: db.dbPath, requestId: 'TEST-PT4-20261201-10' });
    assert.equal(report.matchCount, 1);
    assert.equal(report.files.walPresentBefore, true);
    assert.equal(report.hashScope, 'run');
    assert.deepEqual({ main: sha(db.dbPath), wal: sha(`${db.dbPath}-wal`), walSize: statSync(`${db.dbPath}-wal`).size }, before);
  } finally {
    db.cleanup();
  }
});

test('missing required columns stop before any row is read', () => {
  const db = syntheticDb({ columns: 'MessageKey INTEGER PRIMARY KEY, Title TEXT, MessageText TEXT, ReceiveDate TEXT', rows: [] });
  try {
    const result = runCli(['--db', db.dbPath, '--request-id', REQUEST]);
    assert.equal(result.status, 1);
    const error = JSON.parse(result.stderr);
    assert.equal(error.error, 'schema-mismatch');
    assert.deepEqual(error.missingColumns, ['MemoID', 'MessageBody', 'SenderKey']);
    assert.ok(!result.stderr.includes(db.dbPath));
  } finally {
    db.cleanup();
  }
});

test('argument validation rejects anything but an explicit .udb path and a TEST-PT4- id', () => {
  const db = syntheticDb();
  try {
    const cases = [
      [[], 2, 'invalid-request-id'],
      [['--request-id', REQUEST], 2, 'missing-db'],
      [['--db', db.dbPath], 2, 'invalid-request-id'],
      [['--db', db.dbPath, '--request-id', 'REQ-20261201-01'], 2, 'invalid-request-id'],
      [['--db', db.dbPath, '--request-id', "TEST-PT4-1' OR 1=1 --"], 2, 'invalid-request-id'],
      [['--db', db.dbPath, '--request-id', '%'], 2, 'invalid-request-id'],
      [['--db', join(db.directory, 'x.sqlite'), '--request-id', REQUEST], 2, 'invalid-db'],
      [['--db', join(db.directory, '없는 파일.udb'), '--request-id', REQUEST], 1, 'db-not-found'],
      [['--db', db.directory, '--request-id', REQUEST], 2, 'invalid-db'],
      [['--unknown', 'x'], 2, 'invalid-argument'],
    ];
    for (const [args, status, code] of cases) {
      const result = runCli(args);
      assert.equal(result.status, status, `${args.join(' ')} ${result.stderr}`);
      assert.equal(JSON.parse(result.stderr).error, code, args.join(' '));
      assert.ok(!result.stderr.includes(db.directory), 'path leaked');
    }
  } finally {
    db.cleanup();
  }
});

test('no match exits with 3 and an empty row list', () => {
  const db = syntheticDb();
  try {
    const result = runCli(['--db', db.dbPath, '--request-id', 'TEST-PT4-NOPE']);
    assert.equal(result.status, 3);
    assert.equal(JSON.parse(result.stdout).matchCount, 0);
  } finally {
    db.cleanup();
  }
});

test('a non-SQLite .udb file fails without exposing its path or content', () => {
  const db = syntheticDb();
  const fake = join(db.directory, '가짜.udb');
  try {
    // 합성 임시 디렉터리 안에만 만든다.
    spawnSync(process.execPath, ['-e', `require('node:fs').writeFileSync(${JSON.stringify(fake)}, '이건 DB가 아닙니다')`]);
    const result = runCli(['--db', fake, '--request-id', REQUEST]);
    assert.equal(result.status, 1);
    const error = JSON.parse(result.stderr);
    assert.ok(['open-failed', 'query-only-failed', 'schema-read-failed'].includes(error.error), error.error);
    assert.ok(!result.stderr.includes('가짜') && !result.stderr.includes('DB가 아닙니다'));
  } finally {
    db.cleanup();
  }
});

test('the same salt gives comparable key hashes across runs and the env salt works', () => {
  const db = syntheticDb();
  try {
    const a = inspectTestMessage({ dbPath: db.dbPath, requestId: REQUEST, hashSalt: 's1' }).rows[0].keys;
    const b = inspectTestMessage({ dbPath: db.dbPath, requestId: REQUEST, hashSalt: 's1' }).rows[0].keys;
    const c = inspectTestMessage({ dbPath: db.dbPath, requestId: REQUEST, hashSalt: 's2' }).rows[0].keys;
    assert.deepEqual(a, b);
    assert.notEqual(a.messageKey.hash, c.messageKey.hash);
    const out = [];
    const code = main(['--db', db.dbPath, '--request-id', REQUEST], {
      stdout: { write: (s) => out.push(s) }, stderr: { write: (s) => out.push(s) }, env: { PUMUITALK_HASH_SALT: 's1' },
    });
    assert.equal(code, 0);
    const report = JSON.parse(out.join(''));
    assert.equal(report.hashScope, 'salt');
    assert.deepEqual(report.rows[0].keys, a);
  } finally {
    db.cleanup();
  }
});

// ---- 압축 본문 · 제목 한정 · 수신 시각 형식 ----
// 압축 형식(BLOB은 Brotli, "{COMP}" + base64(zlib(UTF-16LE)))과 "YYYY/MM/DD HH:MM:SS (요일)"은 공개 저장소의 해석을 따른 가정이다.
// docs/research/coolmessenger-reference-review.md. 실제 젠투 저장 방식으로 검증하지 않았다.
const brotli = (text) => brotliCompressSync(Buffer.from(text, 'utf8'));
const comp = (text) => `{COMP}${deflateSync(Buffer.from(text, 'utf16le')).toString('base64')}`;
const asHtml = (text) => `<p>${text.replace(/\n/g, '<br>')}</p>`;
const TITLE_WITH_ID = `(품의) 합성 압축 확인 ${REQUEST}`;
// 타입을 지정하지 않은 컬럼은 BLOB·정수를 저장한 형태 그대로 둔다.
const FREE_COLUMNS = COLUMNS.replace('MessageBody TEXT, MessageText TEXT', 'MessageBody, MessageText')
  .replace('ReceiveDate TEXT', 'ReceiveDate');
const compressedRow = (values) => ({
  MessageKey: 21n, MemoID: 'memo-압축', Title: TITLE_WITH_ID, SenderKey: SECRET_SENDER,
  ReceiveDate: '2026/12/01 09:00:05 (화)', ...values,
});
const inspectRows = (rows, options = {}) => {
  const db = syntheticDb({ columns: FREE_COLUMNS, rows });
  try {
    return inspectTestMessage({ dbPath: db.dbPath, requestId: REQUEST, ...options });
  } finally {
    db.cleanup();
  }
};
const SECRETS = ['합성 연필', '합성상사', 'example.test', '합성 압축 확인', SECRET_SENDER, '09:00:05', '{COMP}'];
const assertNoSecrets = (report, name, extra = []) => {
  const output = JSON.stringify(report);
  for (const secret of [...SECRETS, ...extra]) assert.ok(!output.includes(secret), `${name} leaked ${secret}`);
};

test('finds a test message in every plain, Brotli and {COMP} column combination', () => {
  const text = v1(REQUEST, '합성 연필', `합성 압축 확인 ${REQUEST}`);
  const cases = [
    ['평문 + 평문', text, text, ['plain', 'plain']],
    ['평문 + COMP', text, comp(text), ['plain', 'comp-zlib-utf16le']],
    ['Brotli + COMP', brotli(text), comp(text), ['brotli', 'comp-zlib-utf16le']],
    ['Brotli + HTML', brotli(text), asHtml(text), ['brotli', 'plain']],
    ['빈 문자열 + COMP', '', comp(text), ['plain', 'comp-zlib-utf16le']],
    ['NULL + Brotli', null, brotli(text), [undefined, 'brotli']],
    ['COMP Text + NULL', comp(text), null, ['comp-zlib-utf16le', undefined]],
  ];
  for (const [name, MessageText, MessageBody, [textEncoding, bodyEncoding]] of cases) {
    const report = inspectRows([compressedRow({ MessageText, MessageBody })]);
    assert.equal(report.version, 2, name);
    assert.deepEqual([report.matchCount, report.unconfirmedCount, report.unconfirmed], [1, 0, []], name);
    const [row] = report.rows;
    assert.equal(row.titleHasRequestId, true, name);
    assert.equal(row.bodies.MessageText.encoding, textEncoding, name);
    assert.equal(row.bodies.MessageBody.encoding, bodyEncoding, name);
    const decoded = [row.bodies.MessageText, row.bodies.MessageBody].find((body) => body.requestIdLine);
    assert.equal(decoded.parse.status, 'parsed', name);
    assert.equal(decoded.length, text.length, name);
    assert.match(decoded.v1Checksum, /^[0-9a-f]{8}$/, name);
    assertNoSecrets(report, name);
  }
});

test('decoded columns are compared by their text and report the stored form', () => {
  const text = v1(REQUEST, '합성 연필', `합성 압축 확인 ${REQUEST}`);
  const [row] = inspectRows([compressedRow({ Title: text.split('\n')[0], MessageText: brotli(text), MessageBody: comp(text) })]).rows;
  assert.equal(row.bodies.identical, true);
  assert.equal(row.bodies.MessageText.storedType, 'blob');
  assert.equal(row.bodies.MessageBody.storedType, 'text');
  assert.equal(row.bodies.MessageText.storedLength, brotli(text).length);
  assert.equal(row.bodies.MessageBody.storedLength, comp(text).length);
  assert.deepEqual(row.title.sameAsBodyFirstLine, { MessageBody: true, MessageText: true });
});

test('compressed rows are read only when the title carries the exact test request id', () => {
  const text = v1(REQUEST);
  for (const Title of ['(품의) 합성 압축 확인', `(품의) 합성 ${REQUEST}0`, `(품의) 합성 X${REQUEST}`,
    `(품의) 합성 ${REQUEST}-재전송`, '일반 제목', '', null]) {
    const report = inspectRows([compressedRow({ Title, MessageText: brotli(text), MessageBody: comp(text) })]);
    assert.deepEqual([report.matchCount, report.unconfirmedCount], [0, 0], String(Title));
  }
});

test('plain rows are still matched by the body line when the title lacks the id', () => {
  const report = inspectRows([compressedRow({ Title: '(품의) 합성 테스트', MessageText: v1(REQUEST) })]);
  assert.equal(report.matchCount, 1);
  assert.equal(report.rows[0].titleHasRequestId, false);
});

test('a title match with an unreadable or unconfirmed body is reported apart from no match', () => {
  const text = v1(REQUEST);
  const zlibBase64 = (bytes) => `{COMP}${deflateSync(Buffer.from(bytes)).toString('base64')}`;
  const huge = 'a'.repeat(5 * 1024 * 1024);
  const cases = [
    ['손상 Brotli', { MessageText: Buffer.from('합성 손상 값') }, 'MessageText', 'brotli-failed'],
    ['잘린 Brotli', { MessageText: brotli(text).subarray(0, 20) }, 'MessageText', 'brotli-failed'],
    ['UTF-8 아님', { MessageText: brotliCompressSync(Buffer.from([0xff, 0xfe, 0xfd])) }, 'MessageText', 'invalid-utf8'],
    ['base64 아님', { MessageBody: '{COMP}합성!!' }, 'MessageBody', 'invalid-base64'],
    ['빈 COMP', { MessageBody: '{COMP}' }, 'MessageBody', 'invalid-base64'],
    ['zlib 아님', { MessageBody: `{COMP}${Buffer.from('합성 비압축').toString('base64')}` }, 'MessageBody', 'zlib-failed'],
    ['홀수 길이', { MessageBody: zlibBase64([0x41, 0x00, 0x42]) }, 'MessageBody', 'invalid-utf16'],
    ['짝 없는 대리 문자', { MessageBody: zlibBase64([0x00, 0xd8, 0x41, 0x00]) }, 'MessageBody', 'invalid-utf16'],
    ['Brotli 상한 초과', { MessageText: brotli(huge) }, 'MessageText', 'too-large'],
    ['COMP 상한 초과', { MessageBody: comp(huge) }, 'MessageBody', 'too-large'],
    ['HTML만 있음', { MessageBody: asHtml(text) }, 'MessageBody', undefined],
    ['모르는 압축 표식', { MessageBody: '{ZSTD}합성 미지원 값' }, 'MessageBody', 'unsupported-encoding'],
    ['문자열·BLOB 아님', { MessageBody: 123456 }, 'MessageBody', 'unsupported-type'],
  ];
  for (const [name, values, column, decodeError] of cases) {
    const report = inspectRows([compressedRow(values)]);
    assert.deepEqual([report.matchCount, report.unconfirmedCount, report.rows.length], [0, 1, 0], name);
    const body = report.unconfirmed[0].bodies[column];
    assert.equal(body.decodeError, decodeError, name);
    if (decodeError) {
      assert.equal(body.parse, undefined, name);
      assert.equal(body.length, undefined, name);
    }
    assert.equal(report.unconfirmed[0].bodies.identical, false, name);
    assert.deepEqual(report.unconfirmed[0].decodeFailures, decodeError ? [column] : [], name);
    assert.equal(report.decodeFailureCount, decodeError ? 1 : 0, name);
    assertNoSecrets(report, name, ['합성 손상', '합성 비압축', '합성 미지원', 'aaaaaaaa', '123456']);
  }
});

test('a damaged column stays damaged while another column confirms the message', () => {
  const report = inspectRows([compressedRow({ MessageText: Buffer.from('합성 손상 값'), MessageBody: comp(v1(REQUEST)) })]);
  assert.equal(report.matchCount, 1);
  const { MessageText, MessageBody, identical } = report.rows[0].bodies;
  assert.equal(MessageText.decodeError, 'brotli-failed');
  assert.equal(MessageText.requestIdLine, undefined);
  assert.equal(MessageBody.parse.status, 'parsed');
  assert.equal(identical, false);
  assert.deepEqual(report.rows[0].decodeFailures, ['MessageText']);
  assert.equal(report.decodeFailureCount, 1);
});

test('exit code is 0 only when every target row is confirmed and readable', () => {
  const good = () => comp(v1(REQUEST));
  const cases = [
    [[{ MessageBody: good() }], 0],
    [[{ MessageText: Buffer.from('합성 손상 값'), MessageBody: good() }], 4],
    [[{ MessageBody: good() }, { MessageKey: 22n, MessageBody: '{COMP}!!' }], 4],
    [[{ MessageBody: good() }, { MessageKey: 22n, MessageBody: asHtml(v1(REQUEST)) }], 4],
    [[{ MessageBody: '{COMP}!!' }], 4],
    [[{ Title: '일반 제목', MessageBody: '{COMP}!!' }], 3],
  ];
  for (const [rows, status] of cases) {
    const db = syntheticDb({ columns: FREE_COLUMNS, rows: rows.map(compressedRow) });
    try {
      const result = runCli(['--db', db.dbPath, '--request-id', REQUEST]);
      assert.equal(result.status, status, result.stdout + result.stderr);
      assert.ok(!result.stdout.includes(db.directory) && !result.stdout.includes('{COMP}'));
    } finally {
      db.cleanup();
    }
  }
});

test('compares the slash date with weekday and rejects impossible or unknown formats', () => {
  const sentAt = '2026-12-01T09:00:00+09:00';
  const received = (ReceiveDate) => inspectRows([compressedRow({ MessageText: v1(REQUEST), ReceiveDate })], { sentAt }).rows[0].receiveDate;
  for (const value of ['2026/12/01 09:00:05 (화)', '2026/12/01 09:00:05', ' 2026/12/01 09:00:05 (화) ']) {
    assert.deepEqual(received(value).differenceSeconds, { asUtc: 32405, asKst: 5 }, value);
  }
  assert.equal(received('2026/12/01 09:00:05 (화)').shape.pattern, '9999/99/99 99:99:99 (?)');
  assert.deepEqual(received('2028/02/29 09:00:05 (화)').differenceSeconds.unrecognized, undefined);
  for (const value of ['2026/02/29 09:00:05 (일)', '2026/13/01 09:00:05', '2026/12/00 09:00:05', '2026/12/01 24:00:00',
    '2026/12/01 09:60:00', '2026/12/01 09:00:60', '2026/12/01 09:00', '2026/12/01 09:00:05 (Tue)',
    '2026/12/01 09:00:05 (화) 뒤', '2026.12.01 09:00:05']) {
    assert.deepEqual(received(value).differenceSeconds, { unrecognized: true }, value);
    assert.equal(received(value).format, 'unrecognized', value);
  }
});

test('reports the receive date format even without a sent time', () => {
  for (const [ReceiveDate, format] of [['2026/12/01 09:00:05 (화)', 'slash'], ['2026-12-01 09:00:05', 'iso'],
    [1764547205, 'number'], ['어제', 'unrecognized'], [null, 'null']]) {
    const report = inspectRows([compressedRow({ MessageText: v1(REQUEST), ReceiveDate })]);
    assert.equal(report.rows[0].receiveDate.format, format, String(ReceiveDate));
    assert.equal(report.rows[0].receiveDate.differenceSeconds, null);
    assert.ok(!JSON.stringify(report).includes('어제') && !JSON.stringify(report).includes('1764547205'));
  }
});
