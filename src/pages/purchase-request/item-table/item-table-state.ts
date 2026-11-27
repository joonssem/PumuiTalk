import type { ItemTable, ItemTableIssue } from '../../../export/item-table.ts';

export const issueLabels: Record<ItemTableIssue, string> = {
  'amount-unconfirmed': '금액 확인 전', 'amount-unknown': '금액 미확인', 'unit-price-unknown': '단가 미확인', 'quantity-unknown': '수량 미확인',
};

/** 복사 버튼 가까이에 보일 남은 항목. 없으면 빈 목록. */
export function remainingNotes(table: Pick<ItemTable, 'rows' | 'unconfirmedCount' | 'unknownCount' | 'unconfirmedShippingCount'>): string[] {
  const count = (issue: ItemTableIssue) => table.rows.filter(row => row.issues.includes(issue)).length;
  const note = (value: number, label: string, unit = '개') => value ? `${label} ${value}${unit}` : '';
  return [
    note(table.unconfirmedCount, issueLabels['amount-unconfirmed']),
    note(table.unknownCount, issueLabels['amount-unknown']),
    note(count('unit-price-unknown'), issueLabels['unit-price-unknown']),
    note(count('quantity-unknown'), issueLabels['quantity-unknown']),
    note(table.unconfirmedShippingCount, '배송비 확인 전', '건'),
  ].filter(Boolean);
}

/** 표를 복사한 결과. 어느 표를, 어떤 메시지일 때 복사했는지 함께 둔다. */
export type TableCopy = { key: number; ok: boolean; text: string; message: string } | null;

/** 메시지나 표 글이 달라지면 이전 결과는 보이지 않는다. */
export function shownTableCopy(copy: TableCopy, key: number, text: string, message: string): TableCopy {
  return copy && copy.key === key && copy.text === text && copy.message === message ? copy : null;
}
