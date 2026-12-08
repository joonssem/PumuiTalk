// 담당자가 품의 관리에서 확인한 수량·금액·배송비. 받은 원문은 바꾸지 않고 해석 결과의 사본에만 덧씌운다.
import type { MessageItem, MessageShippingGroup, PurchaseMessageV1 } from '../../messenger/index.ts';

export type ItemConfirmation = { versionId: string; itemNumber: number; quantity: number; amount: number };
export type ShippingFeeConfirmation = { versionId: string; key: string; fee: number };
export type ApprovalConfirmations = { items: readonly ItemConfirmation[]; shipping: readonly ShippingFeeConfirmation[] };
export const EMPTY_CONFIRMATIONS: ApprovalConfirmations = { items: [], shipping: [] };

/** 배송비를 한 번 확인할 단위. 배송 그룹이거나, 그룹이 없는 같은 쇼핑몰·업체의 품목이다. */
export type ShippingTarget = {
  key: string;
  groupLabel: string | null;
  shop: MessageItem['shop'];
  seller: string | null;
  budgetName: string | null;
  itemNumbers: number[];
  /** 받은 메시지의 배송비. 확인 전이면 제안값이며 사람이 눌러야 확정된다. */
  received: number | null;
  receivedConfirmed: boolean;
};

const isWon = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

export const isItemConfirmation = (value: ItemConfirmation): boolean =>
  typeof value.versionId === 'string' && isCount(value.itemNumber) && isCount(value.quantity) && isWon(value.amount);
export const isShippingFeeConfirmation = (value: ShippingFeeConfirmation): boolean =>
  typeof value.versionId === 'string' && typeof value.key === 'string' && isWon(value.fee);

export function shippingTargets(message: PurchaseMessageV1): ShippingTarget[] {
  const items = message.budgets.flatMap((budget) => budget.items);
  const targets: ShippingTarget[] = message.shippingGroups.map((group) => ({
    key: `group:${group.label}`, groupLabel: group.label,
    shop: items.find((item) => group.itemNumbers.includes(item.number))?.shop ?? null, seller: group.seller,
    budgetName: group.budgetName ?? group.budgetId,
    itemNumbers: [...group.itemNumbers], received: group.fee.value,
    receivedConfirmed: group.fee.status === 'confirmed' && group.fee.value !== null,
  }));
  const loose = new Map<string, MessageItem[]>();
  for (const item of items) {
    if (item.shipping.kind !== 'item') continue;
    // 확인된 무료배송은 더 볼 것이 없다. 업체를 모르면 다른 품목과 합치지 않는다.
    if (item.shipping.fee.status === 'confirmed' && item.shipping.fee.value === 0) continue;
    const key = item.seller === null ? `item:${item.number}` : `seller:${JSON.stringify([item.shop, item.seller])}`;
    loose.set(key, [...(loose.get(key) ?? []), item]);
  }
  for (const [key, list] of loose) {
    const fees = list.map((item) => item.shipping.kind === 'item' ? item.shipping.fee.value : null);
    targets.push({
      key, groupLabel: null, shop: list[0].shop, seller: list[0].seller, budgetName: null, itemNumbers: list.map((item) => item.number),
      // 여러 품목의 배송비가 한 번인지 각각인지 알 수 없으면 제안하지 않는다.
      received: list.length === 1 || fees.every((fee) => fee === 0) ? fees[0] : null,
      receivedConfirmed: false,
    });
  }
  return targets;
}

/** 확인한 값을 덧씌운 사본. 해당하는 확인이 없으면 받은 값을 그대로 둔다. */
export function applyConfirmations(message: PurchaseMessageV1, versionId: string, confirmations: ApprovalConfirmations): PurchaseMessageV1 {
  const itemEdits = new Map(confirmations.items.filter((c) => c.versionId === versionId && isItemConfirmation(c)).map((c) => [c.itemNumber, c]));
  const fees = new Map(confirmations.shipping.filter((c) => c.versionId === versionId && isShippingFeeConfirmation(c)).map((c) => [c.key, c.fee]));
  if (itemEdits.size === 0 && fees.size === 0) return message;

  const groups: MessageShippingGroup[] = message.shippingGroups.map((group) => {
    const fee = fees.get(`group:${group.label}`);
    return fee === undefined ? group : { ...group, fee: { value: fee, status: 'confirmed' } };
  });
  // 그룹이 없던 품목의 배송비는 업체별로 한 번만 세도록 담당자 확인 그룹으로 묶는다.
  const shippingOf = new Map<number, MessageItem['shipping']>();
  const items = message.budgets.flatMap((budget) => budget.items);
  for (const target of shippingTargets(message)) {
    const fee = fees.get(target.key);
    if (target.groupLabel !== null || fee === undefined) continue;
    if (fee === 0) {
      for (const number of target.itemNumbers) shippingOf.set(number, { kind: 'item', fee: { value: 0, status: 'confirmed' } });
      continue;
    }
    // 내보내기 경고에 그대로 나오므로 화면의 업체·품목 번호와 같은 이름을 쓴다.
    const label = `${target.seller ?? '업체 미확인'}(${target.itemNumbers.join(', ')}번)`;
    const budget = message.budgets.find((entry) => entry.items.some((item) => item.number === target.itemNumbers[0]));
    groups.push({
      label, seller: target.seller, fee: { value: fee, status: 'confirmed' },
      budgetId: budget?.budgetId ?? null, budgetName: budget?.budgetName ?? null, itemNumbers: [...target.itemNumbers],
    });
    for (const number of target.itemNumbers) shippingOf.set(number, { kind: 'group', groupLabel: label });
  }
  const known = new Set(items.map((item) => item.number));
  return {
    ...message,
    shippingGroups: groups,
    budgets: message.budgets.map((budget) => ({
      ...budget,
      items: budget.items.map((item) => {
        const edit = known.has(item.number) ? itemEdits.get(item.number) : undefined;
        const shipping = shippingOf.get(item.number) ?? item.shipping;
        if (!edit) return shipping === item.shipping ? item : { ...item, shipping };
        const divisible = edit.amount % edit.quantity === 0;
        return {
          ...item, shipping, quantity: edit.quantity, amount: { value: edit.amount, status: 'confirmed' as const },
          unitPrice: divisible ? { value: edit.amount / edit.quantity, status: 'confirmed' as const } : { value: null, status: 'unknown' as const },
        };
      }),
    })),
  };
}
