import type { PurchaseItem } from '../../parsers/types.ts';

type DuplicateItem = Pick<PurchaseItem, 'id' | 'shop' | 'seller' | 'productId' | 'productName' | 'option' | 'budgetId' | 'budgetName' | 'parentItemId'>;

export type PotentialDuplicate = { existingItemId: string; incomingItemId: string };

// 이름·옵션 비교용 정규화: NFKC, 소문자, 공백·구두점·기호 제거. 한글·영문·숫자만 남긴다.
function normalizeText(value: string | null): string {
  if (value === null) return '';
  return value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

function normalizeId(value: string | null): string | null {
  const trimmed = value?.normalize('NFKC').trim().toLowerCase() ?? '';
  return trimmed === '' ? null : trimmed;
}

interface Key {
  item: DuplicateItem;
  seller: string | null;
  productId: string | null;
  name: string;
  option: string;
  budget: string | null;
}

function budgetKey(item: DuplicateItem): string | null {
  // 예산 식별은 ID를 우선하고, ID가 없으면 이름으로 비교한다.
  const id = normalizeId(item.budgetId);
  if (id !== null) return `id:${id}`;
  const name = normalizeText(item.budgetName);
  return name === '' ? null : `name:${name}`;
}

function keyOf(item: DuplicateItem): Key {
  return {
    item,
    seller: normalizeText(item.seller) || null,
    productId: normalizeId(item.productId),
    name: normalizeText(item.productName),
    option: normalizeText(item.option),
    budget: budgetKey(item),
  };
}

function isCandidate(item: DuplicateItem): boolean {
  // 예산 분할 행(원본 ID를 가리키는 행)은 원본과 함께 집계하지 않으므로 중복 경고에서 제외한다.
  return item.parentItemId === null;
}

function sameProduct(a: Key, b: Key): boolean {
  // 둘 다 상품 ID가 있으면 ID로만 판단하고, 한쪽이라도 없으면 정규화한 상품명으로 판단한다.
  if (a.productId !== null && b.productId !== null) return a.productId === b.productId;
  return a.name !== '' && a.name === b.name;
}

function compatible(a: Key, b: Key): boolean {
  if (a.item.shop !== b.item.shop) return false;
  // 업체나 예산이 한쪽에 아직 없으면 알 수 없으므로 충돌로 보지 않고, 둘 다 있으면 같아야 한다.
  if (a.seller !== null && b.seller !== null && a.seller !== b.seller) return false;
  if (a.budget !== null && b.budget !== null && a.budget !== b.budget) return false;
  // 같은 상품이어도 옵션이 다르면 별개 품목이다.
  if (a.option !== b.option) return false;
  return sameProduct(a, b);
}

/**
 * 기존 품목과 새로 가져온 품목 사이의 중복 가능성을 찾는다.
 * 쇼핑몰·업체·상품 ID(없으면 정규화한 상품명)·옵션·예산을 함께 비교한다.
 * 결과는 사용자 확인용 경고이며 병합이나 삭제는 하지 않는다. 입력은 변경하지 않는다.
 */
export function findPotentialDuplicates(
  existing: readonly DuplicateItem[],
  incoming: readonly DuplicateItem[],
): PotentialDuplicate[] {
  const existingKeys = existing.filter(isCandidate).map(keyOf);
  const result: PotentialDuplicate[] = [];
  const seen = new Set<string>();
  for (const next of incoming.filter(isCandidate).map(keyOf)) {
    for (const current of existingKeys) {
      if (current.item.id === next.item.id || !compatible(current, next)) continue;
      const pair = JSON.stringify([current.item.id, next.item.id]);
      if (seen.has(pair)) continue;
      seen.add(pair);
      result.push({ existingItemId: current.item.id, incomingItemId: next.item.id });
    }
  }
  return result;
}
