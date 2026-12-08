// 테스트용: xls-writer.ts가 만든 .xls를 OLE·BIFF8 구조대로 다시 읽는다.
export function readXls(bytes) {
  const b = Buffer.from(bytes);
  const sector = (n) => b.subarray((n + 1) * 512, (n + 2) * 512);
  const fat = [];
  for (let i = 0; i < b.readUInt32LE(44); i++) {
    const s = sector(b.readUInt32LE(76 + i * 4));
    for (let k = 0; k < 512; k += 4) fat.push(s.readUInt32LE(k));
  }
  const chain = (n) => { const out = []; while (n < 0xfffffff0) { out.push(sector(n)); n = fat[n]; } return Buffer.concat(out); };
  const dir = chain(b.readUInt32LE(48));
  const name = dir.subarray(128, 128 + dir.readUInt16LE(128 + 64) - 2).toString('utf16le');
  if (name !== 'Workbook') throw new Error(`Workbook 스트림이 아님: ${name}`);
  const wb = chain(dir.readUInt32LE(128 + 116)).subarray(0, dir.readUInt32LE(128 + 120));
  const recordsFrom = (p) => {
    const out = [];
    for (;;) {
      const id = wb.readUInt16LE(p), n = wb.readUInt16LE(p + 2);
      if (n > 8224) throw new Error('레코드가 너무 김');
      out.push({ id, data: wb.subarray(p + 4, p + 4 + n) });
      p += 4 + n;
      if (id === 0x0a) return out;
    }
  };
  const strings = [];
  let sheetName, sheetAt;
  for (const { id, data } of recordsFrom(0)) {
    if (id === 0x85) { sheetAt = data.readUInt32LE(0); sheetName = data.subarray(8).toString('utf16le'); }
    if (id !== 0xfc && id !== 0x3c) continue;
    for (let p = id === 0xfc ? 8 : 0; p < data.length;) {
      const n = data.readUInt16LE(p);
      strings.push(data.subarray(p + 3, p + 3 + n * 2).toString('utf16le'));
      p += 3 + n * 2;
    }
  }
  const rows = [];
  const records = recordsFrom(sheetAt);
  if (records[0].id !== 0x809) throw new Error('시트 위치가 틀림');
  for (const { id, data } of records) {
    if (id === 0x208) rows[data.readUInt16LE(0)] = [null, null, null, null, null];
    if (id === 0xfd) rows[data.readUInt16LE(0)][data.readUInt16LE(2)] = strings[data.readUInt32LE(6)];
    if (id === 0x203) rows[data.readUInt16LE(0)][data.readUInt16LE(2)] = data.readDoubleLE(6);
  }
  return { sheetName, rows, recordIds: records.map((r) => r.id) };
}
