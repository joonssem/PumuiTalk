import type { PurchaseItem, ShippingGroup } from '../parsers/types.ts';
import { isAmountConfirmed } from '../domain/purchase/amount.ts';
import { isRequestDepartment } from '../domain/purchase/request-department.ts';
import type { RequestDepartment } from '../domain/purchase/request-department.ts';
import {
  AmountOverflowError, DEPARTMENT_PREFIX, MESSAGE_FORMAT_VERSION, checksum, encodeNullable, encodeValue, formatAmount,
  formatDepartment, formatEndLine, formatSubtotal, formatTotals, shopLabels, summarize,
} from './format.ts';
import type {
  MessageAmount, MessageBudget, MessageItem, MessageItemShipping, MessageShippingGroup, PurchaseMessageV1,
} from './format.ts';

export type BuildPurchaseMessageInput = {
  purpose: string;
  /** 호출자가 생성해 보관하는 안정적인 요청번호. 재전송 시 같은 값을 쓴다. */
  requestId: string;
  /** 메시지에 실을 행. 선택 필터와 분할 원본 제외는 호출자가 한다. */
  items: readonly PurchaseItem[];
  shippingGroups: readonly ShippingGroup[];
  formatVersion?: string;
  /** 고정 목록의 요청 부서 코드. 없거나 null이면 부서 줄을 넣지 않아 기존 V1 본문·확인값과 같다. */
  requestDepartment?: RequestDepartment | null;
};

export type BuildPurchaseMessageResult =
  /** itemIds[번호 - 1]은 메시지의 그 품목 번호에 해당하는 품목 id다. 본문에는 싣지 않는다. */
  | { ok: true; text: string; message: PurchaseMessageV1; itemIds: string[] }
  | {
    ok: false;
    code: 'no-items' | 'invalid-request-id' | 'invalid-request-department' | 'unsupported-version' | 'amount-overflow';
    message: string;
  };

export const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
const DEFAULT_PURPOSE = '물품 구입';
const INDENT = '   ';

const amountOf = (value: number | null, confirmed: boolean): MessageAmount =>
  value === null ? { value: null, status: 'unknown' } : { value, status: confirmed ? 'confirmed' : 'unconfirmed' };

function itemShippingFee(item: PurchaseItem): MessageAmount {
  const value = item.shippingType === 'free' ? 0 : item.displayedShippingFee;
  return amountOf(value, item.shippingFeeConfirmed);
}

function groupFee(group: ShippingGroup): MessageAmount {
  // 담당자가 명시적으로 확인한 금액만 확인으로 본다.
  if (group.confirmedFee !== null) return { value: group.confirmedFee, status: 'confirmed' };
  return amountOf(group.displayedFee, false);
}

function quantityText(item: MessageItem): string {
  const unit = item.unit === null ? '' : encodeValue(item.unit);
  if (item.quantity === null) return item.unit === null ? '미확인' : `미확인 (단위: ${unit})`;
  // 단위가 숫자로 시작하면 수량과 붙어 읽히지 않도록 첫 글자를 이스케이프한다.
  return `${item.quantity}${/^\d/.test(unit) ? `\\${unit}` : unit}`;
}

function shippingText(shipping: MessageItemShipping): string {
  return shipping.kind === 'group' ? `그룹 ${shipping.groupLabel}` : formatAmount(shipping.fee, true);
}

export function renderPurchaseMessage(message: PurchaseMessageV1): string {
  const lines: string[] = [
    `(품의) ${encodeValue(message.purpose)}`,
    `품의톡 형식: ${message.formatVersion}`,
    `요청번호: ${message.requestId}`,
  ];
  if (message.requestDepartment !== undefined) lines.push(`${DEPARTMENT_PREFIX} ${formatDepartment(message.requestDepartment)}`);
  for (const budget of message.budgets) {
    lines.push('', budget.budgetName === null && budget.budgetId === null ? '[예산 미지정]'
      : `[예산] ${encodeNullable(budget.budgetName, '미지정')}`);
    if (budget.budgetId !== null) lines.push(`예산 ID: ${encodeValue(budget.budgetId)}`);
    for (const item of budget.items) {
      lines.push(`${item.number}. 상품명: ${encodeValue(item.productName)}`);
      const field = (key: string, value: string) => lines.push(`${INDENT}${key}: ${value}`);
      field('쇼핑몰', item.shop === null ? '미확인' : shopLabels[item.shop]);
      if (item.seller !== null) field('판매업체', encodeValue(item.seller));
      if (item.option !== null) field('옵션', encodeValue(item.option));
      field('수량', quantityText(item));
      field('단가', formatAmount(item.unitPrice));
      field('상품금액', formatAmount(item.amount));
      field('배송', shippingText(item.shipping));
      if (item.productUrl !== null) field('URL', encodeValue(item.productUrl));
    }
    lines.push(formatSubtotal(budget.subtotal));
  }
  if (message.shippingGroups.length > 0) {
    lines.push('', '[배송비]');
    for (const group of message.shippingGroups) {
      lines.push(`${group.label}. 판매업체: ${encodeNullable(group.seller, '미확인')}`);
      lines.push(`${INDENT}배송비: ${formatAmount(group.fee, true)}`);
      lines.push(`${INDENT}부담 예산: ${encodeNullable(group.budgetName, '미지정')}`);
      lines.push(`${INDENT}품목: ${group.itemNumbers.join(', ')}`);
      if (group.budgetId !== null) lines.push(`${INDENT}부담 예산 ID: ${encodeValue(group.budgetId)}`);
    }
  }
  lines.push('', '[합계]', ...formatTotals(message.totals));
  const itemCount = message.budgets.reduce((sum, budget) => sum + budget.items.length, 0);
  lines.push('', formatEndLine(itemCount, checksum(lines)));
  return lines.join('\n');
}

/** 정식 품의 메시지 V1을 만든다. 같은 입력이면 항상 같은 문자열을 만든다. */
export function buildPurchaseMessage(input: BuildPurchaseMessageInput): BuildPurchaseMessageResult {
  if ((input.formatVersion ?? MESSAGE_FORMAT_VERSION) !== MESSAGE_FORMAT_VERSION) {
    return { ok: false, code: 'unsupported-version', message: `지원하는 형식은 ${MESSAGE_FORMAT_VERSION}뿐입니다.` };
  }
  if (!REQUEST_ID_PATTERN.test(input.requestId)) {
    return { ok: false, code: 'invalid-request-id', message: '요청번호는 영문·숫자·. _ - 1~64자여야 합니다.' };
  }
  const department = input.requestDepartment ?? null;
  if (department !== null && !isRequestDepartment(department)) {
    return { ok: false, code: 'invalid-request-department', message: '요청 부서는 정해진 목록에서만 고를 수 있습니다.' };
  }
  if (input.items.length === 0) return { ok: false, code: 'no-items', message: '메시지에 실을 품목이 없습니다.' };

  // 예산별로 처음 나온 순서대로 묶고, 순번은 예산 순서를 따라 매긴다.
  const sections = new Map<string, { budgetId: string | null; budgetName: string | null; rows: PurchaseItem[] }>();
  for (const row of input.items) {
    const key = row.budgetId !== null ? `id:${row.budgetId}` : row.budgetName !== null ? `name:${row.budgetName}` : 'none';
    const section = sections.get(key) ?? { budgetId: row.budgetId, budgetName: row.budgetName, rows: [] };
    section.rows.push(row);
    sections.set(key, section);
  }
  const groupsById = new Map(input.shippingGroups.map((group) => [group.id, group]));
  const labels = new Map<string, string>();
  const groups: MessageShippingGroup[] = [];
  const budgetNameById = new Map(input.items.filter((r) => r.budgetId !== null && r.budgetName !== null)
    .map((r) => [r.budgetId as string, r.budgetName as string]));

  let number = 0;
  const budgets: Pick<MessageBudget, 'budgetId' | 'budgetName' | 'items'>[] = [...sections.values()].map((section) => ({
    budgetId: section.budgetId,
    budgetName: section.budgetName,
    items: section.rows.map((row): MessageItem => {
      number++;
      const group = row.shippingGroupId === null ? undefined : groupsById.get(row.shippingGroupId);
      let shipping: MessageItemShipping;
      if (group) {
        let label = labels.get(group.id);
        if (!label) {
          label = `G${labels.size + 1}`;
          labels.set(group.id, label);
          groups.push({
            label, seller: group.seller, fee: groupFee(group), budgetId: group.budgetId,
            budgetName: group.budgetId === null ? null : budgetNameById.get(group.budgetId) ?? null, itemNumbers: [],
          });
        }
        groups.find((g) => g.label === label)?.itemNumbers.push(number);
        shipping = { kind: 'group', groupLabel: label };
      } else {
        shipping = { kind: 'item', fee: itemShippingFee(row) };
      }
      const confirmed = isAmountConfirmed(row);
      return {
        number, productName: row.productName, shop: row.shop, seller: row.seller,
        option: row.option === '' ? null : row.option, productUrl: row.productUrl,
        quantity: row.quantity, unit: row.unit,
        unitPrice: amountOf(row.discountedUnitPrice, confirmed), amount: amountOf(row.calculatedAmount, confirmed),
        shipping,
      };
    }),
  }));

  let summary;
  try {
    summary = summarize(budgets, groups);
  } catch (error) {
    if (error instanceof AmountOverflowError) return { ok: false, code: 'amount-overflow', message: error.message };
    throw error;
  }
  const message: PurchaseMessageV1 = {
    formatVersion: MESSAGE_FORMAT_VERSION,
    requestId: input.requestId,
    ...(department === null ? {} : { requestDepartment: department }),
    purpose: input.purpose.trim() === '' ? DEFAULT_PURPOSE : input.purpose,
    budgets: budgets.map((budget, index) => ({ ...budget, subtotal: summary.subtotals[index] })),
    shippingGroups: groups,
    totals: summary.totals,
  };
  const itemIds = [...sections.values()].flatMap((section) => section.rows.map((row) => row.id));
  return { ok: true, text: renderPurchaseMessage(message), message, itemIds };
}
