// 머리글 한 줄과 글자·숫자만 있는 시트 하나짜리 Excel 97-2003(.xls, BIFF8) 파일을 만든다. 쓰기 전용이다.
// 머리글 서식은 에듀파인 품목내역 업로드 양식과 같다(진회색 바탕, 흰색 굵은 돋움 9pt, 가운데, 가는 테두리).
// 문자열은 공유 문자열로만 넣으므로 '='로 시작해도 수식이 되지 않는다.

export type XlsCell = string | number | null;

const SECTOR = 512;
const FREE = 0xffffffff;
const END_OF_CHAIN = 0xfffffffe;
const FAT_SECTOR = 0xfffffffd;
/** 헤더에 바로 적을 수 있는 FAT 섹터 수. 약 7MB까지 담는다. */
const MAX_FAT_SECTORS = 109;
/** 이보다 작은 스트림은 별도 저장 방식을 써야 하므로 최소 크기를 채운다. */
const MIN_STREAM = 4096;
const MAX_RECORD = 8224;
const MAX_ROWS = 65_536;
const MAX_TEXT = 4_000;
const ROWS_PER_BLOCK = 32;
const DEFAULT_XF = 15;
const HEADER_XF = 16;

const u16 = (value: number) => [value & 0xff, (value >>> 8) & 0xff];
const u32 = (value: number) => [...u16(value & 0xffff), ...u16(value >>> 16)];
const hex = (text: string) => (text.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
const utf16 = (text: string) => Array.from({ length: text.length }, (_, i) => u16(text.charCodeAt(i))).flat();
const record = (id: number, data: number[] = []) => [...u16(id), ...u16(data.length), ...data];

function float64(value: number): number[] {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setFloat64(0, value, true);
  return [...bytes];
}

/** 공유 문자열 표. 한 레코드에 다 들어가지 않으면 문자열 경계에서 CONTINUE로 나눈다. */
function sharedStrings(strings: readonly string[], total: number): number[][] {
  const parts: number[][] = [];
  let current = [...u32(total), ...u32(strings.length)];
  let id = 0xfc;
  for (const text of strings) {
    const entry = [...u16(text.length), 1, ...utf16(text)];
    if (current.length + entry.length > MAX_RECORD) {
      parts.push(record(id, current));
      current = [];
      id = 0x3c;
    }
    for (const byte of entry) current.push(byte);
  }
  parts.push(record(id, current));
  return parts;
}

function globals(sheetName: string, strings: readonly string[], total: number): number[][] {
  const font = (height: number, bold: boolean, color: number, name: string) =>
    record(0x31, [...u16(height), ...u16(bold ? 1 : 0), ...u16(color), ...u16(bold ? 700 : 400), 0, 0, 0, 0, 0, 0, name.length, 1, ...utf16(name)]);
  // 글꼴 4번은 형식상 비어 있어 다섯째 글꼴의 번호가 5다.
  const fonts = [...Array.from({ length: 4 }, () => font(200, false, 0x7fff, 'Arial')), font(180, true, 9, 'Dotum')];
  const styleXfs = Array.from({ length: 15 }, () => record(0xe0, hex('00000000f5ff200000000000000000000000c020')));
  const palette = [[0x59, 0x59, 0x5b], [0xff, 0xff, 0xff], [0xa4, 0xa4, 0xa5], ...Array.from({ length: 53 }, () => [0, 0, 0])];
  const before = [
    record(0x809, hex('000605005a4fcd07c900020006080000')),
    record(0x42, u16(1200)),
    record(0x3d, hex('68010e015c3abe2338000000000001005802')),
    record(0x22, u16(0)),
    ...fonts,
    ...styleXfs,
    record(0xe0, hex('000000000100200000000000000000000000c020')),
    record(0xe0, hex('0500000001001a00007811110a050a0500040820')),
    record(0x293, hex('008000ff')),
    record(0x92, [...u16(palette.length), ...palette.flatMap((rgb) => [...rgb, 0])]),
  ];
  const after = [...sharedStrings(strings, total), record(0x0a)];
  const boundSheet = (offset: number) => record(0x85, [...u32(offset), 0, 0, sheetName.length, 1, ...utf16(sheetName)]);
  const size = [...before, boundSheet(0), ...after].reduce((sum, part) => sum + part.length, 0);
  return [...before, boundSheet(size), ...after];
}

function worksheet(rows: readonly (readonly XlsCell[])[], widths: readonly number[], indexOf: ReadonlyMap<string, number>): number[][] {
  const columns = widths.length;
  const parts = [
    record(0x809, hex('000610005a4fcd07c900020006080000')),
    ...widths.map((width, c) => record(0x7d, [...u16(c), ...u16(c), ...u16(width * 256), ...u16(DEFAULT_XF), ...u16(2), ...u16(0)])),
    record(0x200, [...u32(0), ...u32(rows.length), ...u16(0), ...u16(columns), ...u16(0)]),
  ];
  for (let start = 0; start < rows.length; start += ROWS_PER_BLOCK) {
    const block = rows.slice(start, start + ROWS_PER_BLOCK);
    block.forEach((_, i) => parts.push(record(0x208, [...u16(start + i), ...u16(0), ...u16(columns), ...hex('ff000000000000010f00')])));
    block.forEach((cells, i) => cells.forEach((cell, c) => {
      if (cell === null || cell === '') return;
      const at = [...u16(start + i), ...u16(c), ...u16(start + i === 0 ? HEADER_XF : DEFAULT_XF)];
      parts.push(typeof cell === 'number'
        ? record(0x203, [...at, ...float64(cell)])
        : record(0xfd, [...at, ...u32(indexOf.get(cell) ?? 0)]));
    }));
  }
  parts.push(record(0x23e, hex('b60600000000400000000000000000000000')), record(0x0a));
  return parts;
}

/** Workbook 스트림 하나를 담은 OLE 복합 문서: 헤더, FAT, 디렉터리, 스트림 순서. */
function compoundFile(stream: Uint8Array): Uint8Array {
  const streamSize = Math.max(stream.length, MIN_STREAM);
  const streamSectors = Math.ceil(streamSize / SECTOR);
  let fatSectors = 1;
  while (fatSectors * (SECTOR / 4) < fatSectors + 1 + streamSectors) fatSectors++;
  if (fatSectors > MAX_FAT_SECTORS) throw new Error('.xls 파일이 너무 큽니다.');
  const directory = fatSectors;
  const firstStream = directory + 1;
  const bytes = new Uint8Array((1 + firstStream + streamSectors) * SECTOR);
  const view = new DataView(bytes.buffer);
  const put16 = (at: number, value: number) => view.setUint16(at, value, true);
  const put32 = (at: number, value: number) => view.setUint32(at, value, true);

  bytes.set(hex('d0cf11e0a1b11ae1'), 0);
  put16(24, 0x3e); put16(26, 3); put16(28, 0xfffe); put16(30, 9); put16(32, 6);
  put32(44, fatSectors); put32(48, directory); put32(56, MIN_STREAM);
  put32(60, END_OF_CHAIN); put32(64, 0); put32(68, END_OF_CHAIN); put32(72, 0);
  for (let i = 0; i < MAX_FAT_SECTORS; i++) put32(76 + i * 4, i < fatSectors ? i : FREE);

  const fatAt = (sector: number) => SECTOR + sector * 4;
  for (let i = 0; i < fatSectors * (SECTOR / 4); i++) put32(fatAt(i), FREE);
  for (let i = 0; i < fatSectors; i++) put32(fatAt(i), FAT_SECTOR);
  put32(fatAt(directory), END_OF_CHAIN);
  for (let i = 0; i < streamSectors; i++) put32(fatAt(firstStream + i), i === streamSectors - 1 ? END_OF_CHAIN : firstStream + i + 1);

  const entry = (index: number, name: string, type: number, child: number, start: number, size: number) => {
    const at = (1 + directory) * SECTOR + index * 128;
    if (name) { bytes.set(utf16(name), at); put16(at + 64, (name.length + 1) * 2); bytes[at + 67] = 1; }
    bytes[at + 66] = type;
    put32(at + 68, FREE); put32(at + 72, FREE); put32(at + 76, child);
    put32(at + 116, start); put32(at + 120, size);
  };
  entry(0, 'Root Entry', 5, 1, END_OF_CHAIN, 0);
  entry(1, 'Workbook', 2, FREE, firstStream, streamSize);
  entry(2, '', 0, FREE, 0, 0);
  entry(3, '', 0, FREE, 0, 0);
  bytes.set(stream, (1 + firstStream) * SECTOR);
  return bytes;
}

/** rows의 첫 줄이 머리글이다. widths는 열 너비(글자 수)이며 열 수를 정한다. */
export function buildXls(sheetName: string, rows: readonly (readonly XlsCell[])[], widths: readonly number[]): Uint8Array {
  if (rows.length > MAX_ROWS) throw new Error('.xls 파일에 담을 수 있는 행 수를 넘었습니다.');
  const indexOf = new Map<string, number>();
  let total = 0;
  for (const cell of rows.flat()) {
    if (typeof cell === 'number' && !Number.isFinite(cell)) throw new Error('숫자 셀에 쓸 수 없는 값입니다.');
    if (typeof cell !== 'string' || cell === '') continue;
    if (cell.length > MAX_TEXT) throw new Error('한 칸에 담을 수 있는 글자 수를 넘었습니다.');
    total++;
    if (!indexOf.has(cell)) indexOf.set(cell, indexOf.size);
  }
  const parts = [...globals(sheetName, [...indexOf.keys()], total), ...worksheet(rows, widths, indexOf)];
  const stream = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) { stream.set(part, at); at += part.length; }
  return compoundFile(stream);
}
