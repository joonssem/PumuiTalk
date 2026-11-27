// 품의 메시지 V1의 구조에서 지출 품의서의 '품목내역' 표를 만든다.
// 구매 요청(보내기 전)과 품의 관리(받은 요청)가 같은 함수를 쓴다.
import type { Shop } from '../parsers/types.ts';
import type { MessageItem, MessageShippingGroup, PurchaseMessageV1 } from '../messenger/format.ts';
import { sanitizeTsvCell } from './approval-tsv.ts';

export const ITEM_TABLE_HEADER = ['순번', '내용', '규격', '수량', '단위', '예상단가', '예상금액'] as const;

export type ItemTableIssue = 'amount-unconfirmed' | 'amount-unknown' | 'unit-price-unknown' | 'quantity-unknown';

export interface ItemTableRow {
  kind: 'item' | 'shipping';
  /** '예산 순번-행 순번'. */
  no: string;
  /** 메시지의 품목 번호. 배송비 행은 null. */
  itemNumber: number | null;
  content: string;
  spec: string | null;
  quantity: number | null;
  unit: string | null;
  unitPrice: number | null;
  amount: number | null;
  issues: ItemTableIssue[];
}

export interface ItemTable {
  budgetId: string | null;
  budgetName: string | null;
  rows: ItemTableRow[];
  /** 표에 보이는 예상금액의 합. 금액이 없는 행과 확인하지 않은 배송비는 들어가지 않는다. */
  total: number;
  unconfirmedCount: number;
  unknownCount: number;
  /** 확인하지 않았거나 부담할 표를 정하지 못해 합계에서 뺀 배송비 건수. */
  unconfirmedShippingCount: number;
  /** 모든 행의 값과 배송비가 확인된 상태. */
  ready: boolean;
}

// G마켓 복사본은 옵션 항목 이름과 값이 붙어 온다. 예: '색상핑크', '사이즈선택220x155'.
const OPTION_LABEL = /^(?:색상\s*선택|사이즈\s*선택|상품\s*선택|색상|사이즈|옵션|선택)\s*[:：]?\s*(?=[^\s:：])/;

export function cleanSpec(shop: Shop | null, option: string | null): string | null {
  if (option === null || shop !== 'gmarket') return option;
  return option.split(' / ').map((part) => part.replace(OPTION_LABEL, '')).join(' / ');
}

function itemRow(no: string, item: MessageItem): ItemTableRow {
  const issues: ItemTableIssue[] = [];
  if (item.amount.value === null) issues.push('amount-unknown');
  else if (item.amount.status !== 'confirmed') issues.push('amount-unconfirmed');
  if (item.quantity === null) issues.push('quantity-unknown');
  else if (item.amount.value !== null && item.unitPrice.value === null) issues.push('unit-price-unknown');
  return {
    kind: 'item', no, itemNumber: item.number, content: item.productName, spec: cleanSpec(item.shop, item.option),
    quantity: item.quantity, unit: item.unit ?? (item.quantity === null ? null : '개'),
    unitPrice: item.unitPrice.value, amount: item.amount.value, issues,
  };
}

/**
 * 예산마다 표 하나를 만든다. 확인한 배송비는 부담 예산의 표에 '배송비' 한 행으로 합친다.
 * 부담 예산이 없으면 그 배송 묶음의 품목이 모두 한 표에 있을 때만 그 표에 넣는다.
 */
export function buildItemTables(message: Pick<PurchaseMessageV1, 'shippingGroups'> & {
  budgets: readonly Pick<PurchaseMessageV1['budgets'][number], 'budgetId' | 'budgetName' | 'items'>[];
}): ItemTable[] {
  const members = message.budgets.map((budget) => new Set(budget.items.map((item) => item.number)));
  const fees = message.budgets.map(() => 0);
  const unconfirmedShipping = message.budgets.map(() => 0);
  const holders = (group: MessageShippingGroup) => members
    .map((numbers, index) => (group.itemNumbers.some((n) => numbers.has(n)) ? index : -1))
    .filter((index) => index >= 0);

  for (const group of message.shippingGroups) {
    const containing = holders(group);
    const confirmed = group.fee.status === 'confirmed' && group.fee.value !== null;
    if (confirmed && group.fee.value === 0) continue;
    const byBudget = group.budgetId === null ? -1 : message.budgets.findIndex((b) => b.budgetId === group.budgetId);
    const owner = byBudget >= 0 ? byBudget : containing.length === 1 ? containing[0] : -1;
    if (confirmed && owner >= 0) fees[owner] += group.fee.value as number;
    else for (const index of containing) unconfirmedShipping[index]++;
  }

  return message.budgets.map((budget, index) => {
    const rows = budget.items.map((item, i) => itemRow(`${index + 1}-${i + 1}`, item));
    // 묶음이 아닌 품목은 무료로 확인한 경우에만 배송비가 끝난 것으로 본다.
    for (const item of budget.items) {
      if (item.shipping.kind === 'item' && !(item.shipping.fee.status === 'confirmed' && item.shipping.fee.value === 0)) {
        unconfirmedShipping[index]++;
      }
    }
    if (fees[index] > 0) {
      rows.push({
        kind: 'shipping', no: `${index + 1}-${rows.length + 1}`, itemNumber: null, content: '배송비', spec: null,
        quantity: 1, unit: '건', unitPrice: fees[index], amount: fees[index], issues: [],
      });
    }
    const count = (issue: ItemTableIssue) => rows.filter((row) => row.issues.includes(issue)).length;
    return {
      budgetId: budget.budgetId, budgetName: budget.budgetName, rows,
      total: rows.reduce((sum, row) => sum + (row.amount ?? 0), 0),
      unconfirmedCount: count('amount-unconfirmed'), unknownCount: count('amount-unknown'),
      unconfirmedShippingCount: unconfirmedShipping[index],
      ready: unconfirmedShipping[index] === 0 && rows.every((row) => row.issues.length === 0),
    };
  });
}

/** 붙여넣기용 TSV. 값이 없는 칸은 비운다. 합계 행은 넣지 않는다. */
export function itemTableToTsv(table: ItemTable, options: { header?: boolean } = {}): string {
  const body = table.rows.map((row) => [
    row.no, row.content, row.spec, row.quantity, row.unit, row.unitPrice, row.amount,
  ]);
  const rows = options.header === false ? body : [[...ITEM_TABLE_HEADER], ...body];
  return rows.map((row) => row.map(sanitizeTsvCell).join('\t')).join('\r\n');
}
