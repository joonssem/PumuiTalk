// 품의 메시지 V1의 공통 타입, 값 인코딩, 금액 표기, 집계, 확인값.
import type { Shop, Won } from '../parsers/types.ts';
import { isRequestDepartment, requestDepartments } from '../domain/purchase/request-department.ts';
import type { RequestDepartment } from '../domain/purchase/request-department.ts';

export const MESSAGE_FORMAT_VERSION = 'V1';

export type AmountStatus = 'confirmed' | 'unconfirmed' | 'unknown';
/** confirmed=확인, unconfirmed=값은 있으나 확인 전, unknown=값 없음(미확인). */
export type MessageAmount = { value: Won | null; status: AmountStatus };

export type MessageItemShipping =
  | { kind: 'group'; groupLabel: string }
  | { kind: 'item'; fee: MessageAmount };

export interface MessageItem {
  number: number;
  productName: string;
  shop: Shop | null;
  seller: string | null;
  option: string | null;
  productUrl: string | null;
  quantity: number | null;
  unit: string | null;
  unitPrice: MessageAmount;
  amount: MessageAmount;
  shipping: MessageItemShipping;
}

export interface MessageSubtotal {
  confirmed: Won;
  unconfirmed: Won;
  unconfirmedCount: number;
  unknownCount: number;
  shippingConfirmed: Won;
}

export interface MessageBudget {
  budgetId: string | null;
  budgetName: string | null;
  items: MessageItem[];
  subtotal: MessageSubtotal;
}

export interface MessageShippingGroup {
  label: string;
  seller: string | null;
  fee: MessageAmount;
  budgetId: string | null;
  budgetName: string | null;
  itemNumbers: number[];
}

export interface MessageTotals {
  confirmed: Won;
  unconfirmed: Won;
  unconfirmedCount: number;
  unknownCount: number;
  shippingConfirmed: Won;
  shippingConfirmedGroups: number;
  shippingUnconfirmedGroups: number;
  /** 배송 묶음이 없어 합계 반영을 확인해야 하는 품목 수. 0이면 생략(V1 호환). */
  shippingUnconfirmedItems?: number;
  confirmedTotal: Won;
  totalWithUnconfirmed: Won;
}

export interface PurchaseMessageV1 {
  formatVersion: typeof MESSAGE_FORMAT_VERSION;
  /** 재분석 검토 결과에서는 요청번호 줄이 없으면 null일 수 있다. */
  requestId: string | null;
  /** 고정 목록에서 고른 요청 부서 코드. 고르지 않았으면 속성 자체가 없다(기존 V1과 같은 본문). */
  requestDepartment?: RequestDepartment;
  purpose: string;
  budgets: MessageBudget[];
  shippingGroups: MessageShippingGroup[];
  totals: MessageTotals;
}

// 요청 부서 줄: '요청 부서: 3학년 (grade-3)'. 이름과 코드가 고정 목록과 정확히 맞아야 읽는다.
export const DEPARTMENT_PREFIX = '요청 부서:';
export const formatDepartment = (code: RequestDepartment) => `${requestDepartments[code]} (${code})`;
export function parseDepartment(value: string): RequestDepartment | null {
  const match = /^(.+) \(([^()]+)\)$/.exec(value);
  if (!match || !isRequestDepartment(match[2])) return null;
  return requestDepartments[match[2]] === match[1] ? match[2] : null;
}

export const shopLabels: Record<Shop, string> = {
  gmarket: 'G마켓', iscreammall: '아이스크림몰', elevenst: '11번가', yes24: 'YES24',
  emart: '이마트몰', kyobo: '교보문고', coupang: '쿠팡',
};
export const shopByLabel = new Map(Object.entries(shopLabels).map(([shop, label]) => [label, shop as Shop]));

// 값 인코딩: 개행·탭·역슬래시와 앞뒤 공백을 이스케이프해 한 줄에 담는다.
// 예약어(미확인·미지정)와 같은 실제 값은 앞에 역슬래시를 붙여 null 표기와 구분한다.
const RESERVED = new Set(['미확인', '미지정']);

export function encodeValue(value: string): string {
  if (value === '') return '\\e';
  let body = '';
  for (const ch of value) {
    body += ch === '\\' ? '\\\\' : ch === '\n' ? '\\n' : ch === '\r' ? '\\r' : ch === '\t' ? '\\t' : ch;
  }
  const edge = (ch: string) => ch === ' ' ? '\\s' : `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`;
  const chars = [...body];
  let start = 0;
  while (start < chars.length && /\s/u.test(chars[start])) chars[start] = edge(chars[start++]);
  let end = chars.length - 1;
  while (end >= start && /\s/u.test(chars[end])) chars[end] = edge(chars[end--]);
  const encoded = chars.join('');
  return RESERVED.has(encoded) ? `\\${encoded}` : encoded;
}

export function decodeValue(encoded: string): string {
  let out = '';
  for (let i = 0; i < encoded.length; i++) {
    const ch = encoded[i];
    if (ch !== '\\' || i === encoded.length - 1) { out += ch; continue; }
    const next = encoded[++i];
    if (next === 'n') out += '\n';
    else if (next === 'r') out += '\r';
    else if (next === 't') out += '\t';
    else if (next === 's') out += ' ';
    else if (next === 'e') out += '';
    else if (next === 'u' && /^[0-9a-f]{4}$/i.test(encoded.slice(i + 1, i + 5))) {
      out += String.fromCharCode(Number.parseInt(encoded.slice(i + 1, i + 5), 16));
      i += 4;
    } else out += next;
  }
  return out;
}

/** null은 예약어로, 값은 인코딩해 쓴다. */
export const encodeNullable = (value: string | null, nullText: '미확인' | '미지정') =>
  value === null ? nullText : encodeValue(value);
export const decodeNullable = (encoded: string, nullText: '미확인' | '미지정') =>
  encoded === nullText ? null : decodeValue(encoded);

export const formatWon = (value: Won) => `${value.toLocaleString('ko-KR')}원`;

export function formatAmount(amount: MessageAmount, zeroAsFree = false): string {
  if (amount.value === null) return '미확인';
  const text = zeroAsFree && amount.value === 0 ? '무료' : formatWon(amount.value);
  return amount.status === 'confirmed' ? text : `${text} (확인 전)`;
}

export function parseWon(text: string): Won | null {
  const match = /^(\d{1,3}(?:,\d{3})*|\d+)원$/.exec(text);
  if (!match) return null;
  const value = Number(match[1].replace(/,/g, ''));
  return Number.isSafeInteger(value) ? value : null;
}

export function parseAmount(text: string): MessageAmount | null {
  if (text === '미확인') return { value: null, status: 'unknown' };
  const pending = text.endsWith(' (확인 전)');
  const body = pending ? text.slice(0, -' (확인 전)'.length) : text;
  const value = body === '무료' ? 0 : parseWon(body);
  return value === null ? null : { value, status: pending ? 'unconfirmed' : 'confirmed' };
}

export class AmountOverflowError extends Error {}
function add(a: number, b: number): number {
  const sum = a + b;
  if (!Number.isSafeInteger(sum)) throw new AmountOverflowError('금액 합계가 안전한 정수 범위를 넘습니다.');
  return sum;
}

export function emptySubtotal(): MessageSubtotal {
  return { confirmed: 0, unconfirmed: 0, unconfirmedCount: 0, unknownCount: 0, shippingConfirmed: 0 };
}

/** 품목 금액과 명시적으로 확인된 그룹 배송비(그룹당 1회)로 예산 소계와 전체 합계를 계산한다. */
export function summarize(budgets: readonly Pick<MessageBudget, 'budgetId' | 'items'>[], groups: readonly MessageShippingGroup[]):
  { subtotals: MessageSubtotal[]; totals: MessageTotals } {
  const subtotals = budgets.map((budget) => {
    const subtotal = emptySubtotal();
    for (const item of budget.items) {
      if (item.amount.value === null) subtotal.unknownCount++;
      else if (item.amount.status === 'confirmed') subtotal.confirmed = add(subtotal.confirmed, item.amount.value);
      else {
        subtotal.unconfirmed = add(subtotal.unconfirmed, item.amount.value);
        subtotal.unconfirmedCount++;
      }
    }
    for (const group of groups) {
      if (group.fee.status === 'confirmed' && group.budgetId !== null && group.budgetId === budget.budgetId) {
        subtotal.shippingConfirmed = add(subtotal.shippingConfirmed, group.fee.value as number);
      }
    }
    return subtotal;
  });
  const totals: MessageTotals = {
    confirmed: 0, unconfirmed: 0, unconfirmedCount: 0, unknownCount: 0, shippingConfirmed: 0,
    shippingConfirmedGroups: 0, shippingUnconfirmedGroups: 0, confirmedTotal: 0, totalWithUnconfirmed: 0,
  };
  for (const subtotal of subtotals) {
    totals.confirmed = add(totals.confirmed, subtotal.confirmed);
    totals.unconfirmed = add(totals.unconfirmed, subtotal.unconfirmed);
    totals.unconfirmedCount += subtotal.unconfirmedCount;
    totals.unknownCount += subtotal.unknownCount;
  }
  // 묶음 없는 품목끼리 같은 배송비인지 추측하지 않는다. 확인된 무료만 제외한다.
  const ungrouped = budgets.flatMap(budget => budget.items).filter(item =>
    item.shipping.kind === 'item'
    && !(item.shipping.fee.status === 'confirmed' && item.shipping.fee.value === 0)).length;
  if (ungrouped > 0) totals.shippingUnconfirmedItems = ungrouped;
  for (const group of groups) {
    if (group.fee.status === 'confirmed') {
      totals.shippingConfirmed = add(totals.shippingConfirmed, group.fee.value as number);
      totals.shippingConfirmedGroups++;
    } else {
      totals.shippingUnconfirmedGroups++;
    }
  }
  totals.confirmedTotal = add(totals.confirmed, totals.shippingConfirmed);
  totals.totalWithUnconfirmed = add(totals.confirmedTotal, totals.unconfirmed);
  return { subtotals, totals };
}

export function formatSubtotal(subtotal: MessageSubtotal): string {
  return `소계: 확인 ${formatWon(subtotal.confirmed)} · 확인 전 ${formatWon(subtotal.unconfirmed)} (${subtotal.unconfirmedCount}개)`
    + ` · 미확인 ${subtotal.unknownCount}개 · 배송비 확인 ${formatWon(subtotal.shippingConfirmed)}`;
}

const W = '(\\d{1,3}(?:,\\d{3})*원)';
const SUBTOTAL_LINE = new RegExp(`^소계: 확인 ${W} · 확인 전 ${W} \\((\\d+)개\\) · 미확인 (\\d+)개 · 배송비 확인 ${W}$`);

export function parseSubtotal(line: string): MessageSubtotal | null {
  const match = SUBTOTAL_LINE.exec(line);
  if (!match) return null;
  const [confirmed, unconfirmed, shippingConfirmed] = [match[1], match[2], match[5]].map(parseWon);
  if (confirmed === null || unconfirmed === null || shippingConfirmed === null) return null;
  return { confirmed, unconfirmed, unconfirmedCount: Number(match[3]), unknownCount: Number(match[4]), shippingConfirmed };
}

export const TOTALS_NOTE = '※ 미확인 금액과 확인 전 배송비는 합계에 넣지 않았습니다. 확인 전 포함 합계는 참고용입니다.';

export function formatTotals(totals: MessageTotals): string[] {
  return [
    `상품금액 확인: ${formatWon(totals.confirmed)}`,
    `상품금액 확인 전: ${formatWon(totals.unconfirmed)} (${totals.unconfirmedCount}개)`,
    `상품금액 미확인: ${totals.unknownCount}개`,
    `배송비 확인: ${formatWon(totals.shippingConfirmed)} (${totals.shippingConfirmedGroups}개 그룹)`,
    `배송비 미확인: ${totals.shippingUnconfirmedGroups}개 그룹`,
    ...(totals.shippingUnconfirmedItems ? [`배송비 묶음 미확인: ${totals.shippingUnconfirmedItems}개 품목`] : []),
    `확인 금액 합계: ${formatWon(totals.confirmedTotal)}`,
    `확인 전 포함 합계: ${formatWon(totals.totalWithUnconfirmed)}`,
    TOTALS_NOTE,
  ];
}

/** 합계 줄을 읽어 MessageTotals의 일부를 채운다. 알 수 없는 줄이면 false. */
export function parseTotalsLine(line: string, into: Partial<MessageTotals>): boolean {
  if (line === TOTALS_NOTE) return true;
  const patterns: [RegExp, (m: RegExpExecArray) => Partial<MessageTotals> | null][] = [
    [new RegExp(`^상품금액 확인: ${W}$`), (m) => ({ confirmed: parseWon(m[1]) ?? undefined })],
    [new RegExp(`^상품금액 확인 전: ${W} \\((\\d+)개\\)$`), (m) => ({ unconfirmed: parseWon(m[1]) ?? undefined, unconfirmedCount: Number(m[2]) })],
    [/^상품금액 미확인: (\d+)개$/, (m) => ({ unknownCount: Number(m[1]) })],
    [new RegExp(`^배송비 확인: ${W} \\((\\d+)개 그룹\\)$`), (m) => ({ shippingConfirmed: parseWon(m[1]) ?? undefined, shippingConfirmedGroups: Number(m[2]) })],
    [/^배송비 미확인: (\d+)개 그룹$/, (m) => ({ shippingUnconfirmedGroups: Number(m[1]) })],
    [/^배송비 묶음 미확인: (\d+)개 품목$/, (m) => ({ shippingUnconfirmedItems: Number(m[1]) })],
    [new RegExp(`^확인 금액 합계: ${W}$`), (m) => ({ confirmedTotal: parseWon(m[1]) ?? undefined })],
    [new RegExp(`^확인 전 포함 합계: ${W}$`), (m) => ({ totalWithUnconfirmed: parseWon(m[1]) ?? undefined })],
  ];
  for (const [pattern, read] of patterns) {
    const match = pattern.exec(line);
    if (match) {
      Object.assign(into, read(match));
      return true;
    }
  }
  return false;
}

/** 끝 줄 앞의 비어 있지 않은 줄을 앞뒤 공백을 무시하고 FNV-1a 32비트로 요약한다. */
export function checksum(lines: readonly string[]): string {
  let hash = 0x811c9dc5;
  const canonical = lines.map((line) => line.trim()).filter(Boolean).join('\n');
  for (let i = 0; i < canonical.length; i++) {
    hash ^= canonical.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export const END_LINE = /^\[끝\] 품목 (\d+)개 · 확인값 ([0-9a-f]{8})$/;
export const formatEndLine = (itemCount: number, hash: string) => `[끝] 품목 ${itemCount}개 · 확인값 ${hash}`;
