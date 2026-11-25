import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

test('합성 젠투 WAL의 최신 품의만 읽고 읽기 전용 연결의 쓰기를 거부한다', () => {
  const directory = mkdtempSync(join(tmpdir(), 'pumuitalk-gentoo-'));
  const dbPath = join(directory, 'synthetic.sqlite');
  let writer;
  let reader;
  try {
    writer = new DatabaseSync(dbPath);
    assert.equal(writer.prepare('PRAGMA journal_mode = WAL').get().journal_mode, 'wal');
    writer.exec(`
      CREATE TABLE tbl_recv (
        MessageKey INTEGER PRIMARY KEY,
        Title TEXT NOT NULL,
        MessageText TEXT NOT NULL,
        ReceiveDate TEXT NOT NULL
      );
    `);
    const insert = writer.prepare('INSERT INTO tbl_recv VALUES (?, ?, ?, ?)');
    insert.run(1, '(품의) 이전 합성 요청', '합성 본문 1', '2026-01-01T09:00:00');

    const uri = pathToFileURL(dbPath);
    uri.searchParams.set('mode', 'ro');
    reader = new DatabaseSync(uri.href, { readOnly: true });
    reader.exec('PRAGMA query_only = ON');
    assert.equal(reader.prepare('PRAGMA query_only').get().query_only, 1);
    const latest = reader.prepare(`
      SELECT MessageKey, Title, MessageText FROM tbl_recv
      WHERE Title LIKE ?
      ORDER BY ReceiveDate DESC, MessageKey DESC
      LIMIT 2
    `);
    assert.deepEqual(latest.all('(품의)%').map(row => row.MessageKey), [1]);

    writer.exec('BEGIN');
    insert.run(2, '(품의) 최신 합성 요청', '합성 본문 2', '2026-01-01T10:00:00');
    insert.run(3, '일반 합성 제목', '합성 본문 3', '2026-01-01T11:00:00');
    writer.exec('COMMIT');

    // 쓰기 연결을 연 상태로 두고, 커밋된 WAL을 같은 읽기 연결로 다시 읽는다.
    assert.ok(existsSync(`${dbPath}-wal`));
    assert.deepEqual(latest.all('(품의)%').map(row => ({ ...row })), [
      { MessageKey: 2, Title: '(품의) 최신 합성 요청', MessageText: '합성 본문 2' },
      { MessageKey: 1, Title: '(품의) 이전 합성 요청', MessageText: '합성 본문 1' },
    ]);
    assert.throws(() => reader.exec("UPDATE tbl_recv SET Title = '변경' WHERE MessageKey = 2"),
      error => (error.errcode & 0xff) === 8); // SQLITE_READONLY
    assert.equal(writer.prepare('SELECT Title FROM tbl_recv WHERE MessageKey = 2').get().Title, '(품의) 최신 합성 요청');
  } finally {
    reader?.close();
    writer?.close();
    // 연결 종료 후 DB 파일과 전용 임시 디렉터리만 정리한다.
    rmSync(dbPath, { force: true });
    rmdirSync(directory);
  }
});
