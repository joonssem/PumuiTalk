import type { RequestDepartment } from '../domain/purchase/request-department.ts';
import {
  AmountOverflowError, DEPARTMENT_PREFIX, END_LINE, MESSAGE_FORMAT_VERSION, checksum, decodeNullable, decodeValue, emptySubtotal,
  parseAmount, parseDepartment, parseSubtotal, parseTotalsLine, shopByLabel, summarize,
} from './format.ts';
import type {
  MessageAmount, MessageBudget, MessageItem, MessageShippingGroup, MessageSubtotal, MessageTotals, PurchaseMessageV1,
} from './format.ts';

export type ReviewCode =
  | 'free-form' | 'unsupported-version' | 'missing-request-id' | 'truncated' | 'incomplete-item'
  | 'unrecognized-line' | 'invalid-value' | 'count-mismatch' | 'checksum-mismatch' | 'total-mismatch'
  | 'subtotal-mismatch' | 'shipping-mismatch' | 'unsupported-department';

/** line은 원문 기준 0부터 시작하는 줄 번호다. */
export type ReviewReason = { code: ReviewCode; line?: number; detail: string };

export type ParsePurchaseMessageResult =
  | { status: 'parsed'; message: PurchaseMessageV1; text: string }
  | {
    status: 'review';
    reasons: ReviewReason[];
    purpose: string | null;
    /** 형식을 알아본 범위까지 읽은 내용. 자유 형식이나 미지원 버전이면 null. */
    message: PurchaseMessageV1 | null;
    /** 해석하지 못한 줄(앞뒤 공백 제거). 원문은 text에 그대로 있다. */
    unparsedLines: string[];
    text: string;
  }
  | { status: 'not-purchase'; text: string };

// 쿨메신저 제목 필터와 같은 괄호 변형을 받는다.
const TITLE = /^\s*[(\[{<（【［｛＜]\s*품의\s*[)\]}>）】］｝＞]\s*(.*)$/;
const ITEM_START = /^(\d+)\. 상품명: (.*)$/;
const GROUP_START = /^(G\d+)\. 판매업체: (.*)$/;
const FIELD = /^([^:]+): (.*)$/;
const REQUIRED_ITEM_FIELDS = ['쇼핑몰', '수량', '단가', '상품금액', '배송'];

const unknownAmount = (): MessageAmount => ({ value: null, status: 'unknown' });

type DraftBudget = { budgetId: string | null; budgetName: string | null; items: MessageItem[]; written: MessageSubtotal | null };
type DraftItem = { item: MessageItem; seen: Set<string>; line: number };

export function parsePurchaseMessage(text: string): ParsePurchaseMessageResult {
  const rawLines = text.replace(/\r\n?/g, '\n').split('\n');
  const title = TITLE.exec(rawLines[0] ?? '');
  if (!title) return { status: 'not-purchase', text };
  const purpose = decodeValue(title[1].trim());
  const lines = rawLines.map((line) => line.trim());
  const reasons: ReviewReason[] = [];
  const unparsedLines: string[] = [];
  const review = (message: PurchaseMessageV1 | null): ParsePurchaseMessageResult =>
    ({ status: 'review', reasons, purpose, message, unparsedLines, text });

  const versionIndex = lines.findIndex((line) => line.startsWith('품의톡 형식:'));
  if (versionIndex < 0) {
    reasons.push({ code: 'free-form', detail: '정식 품의 메시지 형식이 아닙니다. 원문을 직접 검토해 주세요.' });
    unparsedLines.push(...lines.slice(1).filter(Boolean));
    return review(null);
  }
  const version = lines[versionIndex].slice('품의톡 형식:'.length).trim();
  if (version !== MESSAGE_FORMAT_VERSION) {
    reasons.push({ code: 'unsupported-version', line: versionIndex, detail: `지원하지 않는 형식 ${version}입니다.` });
    unparsedLines.push(...lines.slice(1).filter(Boolean));
    return review(null);
  }

  let requestId: string | null = null;
  let department: RequestDepartment | null = null;
  let departmentLines = 0;
  const budgets: DraftBudget[] = [];
  const groups: MessageShippingGroup[] = [];
  const writtenTotals: Partial<MessageTotals> = {};
  let section: 'header' | 'budget' | 'shipping' | 'totals' | 'end' = 'header';
  let draft: DraftItem | null = null;
  let group: MessageShippingGroup | null = null;
  let endIndex = -1;
  let endCount = -1;
  let endHash = '';
  let sawTotals = false;

  const invalid = (line: number, detail: string) => reasons.push({ code: 'invalid-value', line, detail });
  const unrecognized = (line: number) => {
    reasons.push({ code: 'unrecognized-line', line, detail: '형식에 없는 줄입니다.' });
    unparsedLines.push(lines[line]);
  };
  const closeItem = () => {
    if (!draft) return;
    const missing = REQUIRED_ITEM_FIELDS.filter((key) => !draft?.seen.has(key));
    if (missing.length > 0) {
      reasons.push({ code: 'incomplete-item', line: draft.line, detail: `${draft.item.number}번 품목에 ${missing.join(', ')} 값이 없습니다.` });
    }
    draft = null;
  };

  for (let index = 1; index < lines.length; index++) {
    const line = lines[index];
    if (line === '' || index === versionIndex) continue;
    if (section === 'end') { unrecognized(index); continue; }

    const end = END_LINE.exec(line);
    if (end) {
      closeItem();
      section = 'end';
      endIndex = index;
      endCount = Number(end[1]);
      endHash = end[2];
      continue;
    }
    if (line === '[예산 미지정]' || line.startsWith('[예산] ')) {
      closeItem();
      section = 'budget';
      budgets.push({
        budgetId: null,
        budgetName: line === '[예산 미지정]' ? null : decodeNullable(line.slice('[예산] '.length), '미지정'),
        items: [], written: null,
      });
      continue;
    }
    if (line === '[배송비]') { closeItem(); section = 'shipping'; continue; }
    if (line === '[합계]') { closeItem(); section = 'totals'; sawTotals = true; continue; }

    if (section === 'header') {
      if (line.startsWith('요청번호:')) requestId = line.slice('요청번호:'.length).trim() || null;
      else if (line.startsWith(DEPARTMENT_PREFIX)) {
        // 값은 사람 이름일 수 있으므로 사유에 원문을 옮기지 않는다.
        departmentLines++;
        department = departmentLines === 1 ? parseDepartment(line.slice(DEPARTMENT_PREFIX.length).trim()) : null;
        if (departmentLines > 1) {
          reasons.push({ code: 'unsupported-department', line: index, detail: '요청 부서 줄이 두 번 이상 있습니다.' });
        } else if (department === null) {
          reasons.push({ code: 'unsupported-department', line: index, detail: '지원하지 않는 요청 부서 값입니다.' });
        }
      } else unrecognized(index);
      continue;
    }
    if (section === 'totals') {
      if (!parseTotalsLine(line, writtenTotals)) unrecognized(index);
      continue;
    }
    if (section === 'shipping') {
      const start = GROUP_START.exec(line);
      if (start) {
        group = { label: start[1], seller: decodeNullable(start[2], '미확인'), fee: unknownAmount(), budgetId: null, budgetName: null, itemNumbers: [] };
        groups.push(group);
        continue;
      }
      const field = FIELD.exec(line);
      if (!group || !field) { unrecognized(index); continue; }
      const [, key, value] = field;
      if (key === '배송비') {
        const fee = parseAmount(value);
        if (fee) group.fee = fee; else invalid(index, `배송비 값 ${value}을 읽지 못했습니다.`);
      } else if (key === '부담 예산') group.budgetName = decodeNullable(value, '미지정');
      else if (key === '부담 예산 ID') group.budgetId = decodeValue(value);
      else if (key === '품목') {
        const numbers = value.split(',').map((part) => Number(part.trim()));
        if (numbers.every((n) => Number.isSafeInteger(n) && n > 0)) group.itemNumbers = numbers;
        else invalid(index, `품목 번호 ${value}을 읽지 못했습니다.`);
      } else unrecognized(index);
      continue;
    }

    // 예산 구간
    const budget = budgets.at(-1) as DraftBudget;
    const start = ITEM_START.exec(line);
    if (start) {
      closeItem();
      const item: MessageItem = {
        number: Number(start[1]), productName: decodeValue(start[2]), shop: null, seller: null, option: null,
        productUrl: null, quantity: null, unit: null, unitPrice: unknownAmount(), amount: unknownAmount(),
        shipping: { kind: 'item', fee: unknownAmount() },
      };
      budget.items.push(item);
      draft = { item, seen: new Set(), line: index };
      continue;
    }
    if (line.startsWith('소계:')) {
      closeItem();
      const written = parseSubtotal(line);
      if (written) budget.written = written; else invalid(index, '소계 줄을 읽지 못했습니다.');
      continue;
    }
    const field = FIELD.exec(line);
    if (field && field[1] === '예산 ID' && !draft && budget.items.length === 0) {
      budget.budgetId = decodeValue(field[2]);
      continue;
    }
    if (!draft || !field) { unrecognized(index); continue; }
    const current: DraftItem = draft;
    const [, key, value] = field;
    current.seen.add(key);
    const item = current.item;
    switch (key) {
      case '쇼핑몰': {
        const shop = shopByLabel.get(value);
        if (shop) item.shop = shop; else if (value !== '미확인') invalid(index, `알 수 없는 쇼핑몰 ${value}입니다.`);
        break;
      }
      case '판매업체': item.seller = decodeValue(value); break;
      case '옵션': item.option = decodeValue(value); break;
      case 'URL': item.productUrl = decodeValue(value); break;
      case '수량': {
        const unknown = /^미확인(?: \(단위: (.*)\))?$/.exec(value);
        const known = /^(\d+)(.*)$/.exec(value);
        if (unknown) {
          item.unit = unknown[1] === undefined ? null : decodeValue(unknown[1]);
        } else if (known && Number.isSafeInteger(Number(known[1])) && Number(known[1]) > 0) {
          item.quantity = Number(known[1]);
          item.unit = known[2] === '' ? null : decodeValue(known[2]);
        } else invalid(index, `수량 값 ${value}을 읽지 못했습니다.`);
        break;
      }
      case '단가':
      case '상품금액': {
        const amount = parseAmount(value);
        if (!amount) invalid(index, `${key} 값 ${value}을 읽지 못했습니다.`);
        else if (key === '단가') item.unitPrice = amount; else item.amount = amount;
        break;
      }
      case '배송': {
        const grouped = /^그룹 (G\d+)$/.exec(value);
        const fee = grouped ? null : parseAmount(value);
        if (grouped) item.shipping = { kind: 'group', groupLabel: grouped[1] };
        else if (fee) item.shipping = { kind: 'item', fee };
        else invalid(index, `배송 값 ${value}을 읽지 못했습니다.`);
        break;
      }
      default:
        current.seen.delete(key);
        unrecognized(index);
    }
  }
  closeItem();

  const items = budgets.flatMap((budget) => budget.items);
  if (requestId === null) reasons.push({ code: 'missing-request-id', detail: '요청번호 줄이 없습니다.' });
  if (endIndex < 0) {
    reasons.push({ code: 'truncated', detail: '끝 줄이 없어 메시지가 잘렸을 수 있습니다.' });
  } else {
    if (endCount !== items.length) {
      reasons.push({ code: 'count-mismatch', line: endIndex, detail: `끝 줄의 품목 수 ${endCount}개와 읽은 품목 ${items.length}개가 다릅니다.` });
    }
    if (checksum(rawLines.slice(0, endIndex)) !== endHash) {
      reasons.push({ code: 'checksum-mismatch', line: endIndex, detail: '메시지 내용이 생성 후 바뀌었습니다.' });
    }
  }
  const numbers = items.map((item) => item.number);
  if (numbers.some((n, i) => n !== i + 1)) {
    reasons.push({ code: 'invalid-value', detail: '품목 순번이 1부터 차례대로 이어지지 않습니다.' });
  }

  // 배송 그룹과 품목의 연결이 서로 맞는지 확인한다.
  for (const item of items) {
    if (item.shipping.kind === 'group' && !groups.some((g) => g.label === (item.shipping as { groupLabel: string }).groupLabel)) {
      reasons.push({ code: 'shipping-mismatch', detail: `${item.number}번 품목의 배송 그룹 ${item.shipping.groupLabel}이 없습니다.` });
    }
  }
  for (const g of groups) {
    const expected = items.filter((item) => item.shipping.kind === 'group' && item.shipping.groupLabel === g.label).map((item) => item.number);
    if (expected.join(',') !== g.itemNumbers.join(',') && endIndex >= 0) {
      reasons.push({ code: 'shipping-mismatch', detail: `배송 그룹 ${g.label}의 품목 목록이 품목의 배송 표시와 다릅니다.` });
    }
    if (g.fee.status === 'confirmed' && g.fee.value === null) invalid(-1, '확인된 배송비에 값이 없습니다.');
  }

  let summary: ReturnType<typeof summarize>;
  try {
    summary = summarize(budgets, groups);
  } catch (error) {
    if (!(error instanceof AmountOverflowError)) throw error;
    reasons.push({ code: 'invalid-value', detail: error.message });
    summary = { subtotals: budgets.map(emptySubtotal), totals: summarize([], []).totals };
  }
  const complete = endIndex >= 0;
  budgets.forEach((budget, index) => {
    const label = budget.budgetName ?? '미지정';
    if (budget.written === null) {
      if (complete) reasons.push({ code: 'subtotal-mismatch', detail: `예산 ${label}의 소계 줄이 없습니다.` });
    } else if (JSON.stringify(budget.written) !== JSON.stringify(summary.subtotals[index])) {
      reasons.push({ code: 'subtotal-mismatch', detail: `예산 ${label}의 소계가 품목 금액과 맞지 않습니다.` });
    }
  });
  if (complete || sawTotals) {
    const keys = [...new Set([...Object.keys(summary.totals), ...Object.keys(writtenTotals)])] as (keyof MessageTotals)[];
    const mismatched = keys.filter(key => {
      // 예전 V1에는 이 줄이 없다. 본문에서 재계산하되 있는 줄의 오류는 검토한다.
      if (key === 'shippingUnconfirmedItems') {
        return writtenTotals[key] !== undefined && writtenTotals[key] !== (summary.totals[key] ?? 0);
      }
      return writtenTotals[key] !== summary.totals[key];
    });
    const requiredKeys = Object.keys(summary.totals).filter(key => key !== 'shippingUnconfirmedItems');
    if (mismatched.length > 0 && (complete || requiredKeys.every(key => key in writtenTotals))) {
      reasons.push({ code: 'total-mismatch', detail: `합계 ${mismatched.join(', ')}가 품목·배송비와 맞지 않습니다.` });
    }
  }

  const message: PurchaseMessageV1 = {
    formatVersion: MESSAGE_FORMAT_VERSION,
    requestId,
    ...(department === null ? {} : { requestDepartment: department }),
    purpose,
    budgets: budgets.map((budget, index): MessageBudget => ({
      budgetId: budget.budgetId, budgetName: budget.budgetName, items: budget.items, subtotal: summary.subtotals[index],
    })),
    shippingGroups: groups,
    totals: summary.totals,
  };
  return reasons.length === 0 ? { status: 'parsed', message, text } : review(message);
}
