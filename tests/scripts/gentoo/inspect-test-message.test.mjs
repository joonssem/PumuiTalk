// 합성 임시 SQLite DB에서만 실행한다. 운영 젠투 DB나 실제 메시지는 사용하지 않는다.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { inspectTestMessage, main } from '../../../scripts/gentoo/inspect-test-message.mjs';
import { buildPurchaseMessage } from '../../../src/messenger/index.ts';

const SCRIPT = resolve('scripts/gentoo/inspect-test-message.mjs');
const REQUEST = 'TEST-PT4-20261201-01';
const SECRET_KEY = 987654321012n;
const SECRET_SENDER = 'sender-합성-비밀키';
const PRIVATE_CHAT = '합성 일반 대화: 개인 일정 이야기';

function v1(requestId, productName = '합성 연필') {
  const item = {
    id: 'i1', importBatchId: 'b', shop: 'gmarket', seller: '합성상사', productId: null, productName,
    option: null, productUrl: 'https://example.test/p?a=1&b=2', quantity: 2, unit: '개', selected: true,
    originalUnitPrice: null, discountedUnitPrice: 500, displayedOriginalAmount: null, displayedPayableAmount: 1000,
    discountAmount: null, calculatedAmount: 1000, priceSource: 'line-total', priceVerified: true, shippingGroupId: null,
    displayedShippingFee: null, shippingType: 'unknown', freeShippingThreshold: null, shippingFeeConfirmed: false,
    budgetId: null, budgetName: null, purpose: null, parentItemId: null, importedAt: 'x', parserVersion: 't',
    warnings: [], sourceEvidence: [], userVerified: false,
  };
  const built = buildPurchaseMessage({ purpose: '합성 테스트', requestId, items: [item], shippingGroups: [] });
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
