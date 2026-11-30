import type { PurchaseItem, ShippingGroup } from '../parsers/types.ts';
import { isRequestDepartment } from '../domain/purchase/request-department.ts';
import type { RequestDepartment } from '../domain/purchase/request-department.ts';
import type { PriceBasis } from '../domain/purchase/price-basis.ts';

export type DraftBudget = { id: string | null; name: string };
type DraftShippingConfirmation = { groupId: string; fee: number; budgetId: string | null; confirmedAt: string; basis: string };

type DraftShippingDeferral = { key: string; basis: string };

export type PurchaseDraft = {
  items: readonly PurchaseItem[];
  purpose: string;
  recentBudgets: readonly DraftBudget[];
  favoriteBudgets: readonly DraftBudget[];
  requestNumber: string;
  requestDepartment?: RequestDepartment | null;
  shippingGroups?: readonly ShippingGroup[];
  shippingConfirmations?: readonly DraftShippingConfirmation[];
  /** 배송비를 담당자에게 맡긴 기록. */
  shippingDeferrals?: readonly DraftShippingDeferral[];
  /** 품의 예상단가 기준. 없는 옛 초안의 품목은 장바구니의 쿠폰 적용 후 금액이다. */
  priceBasis?: PriceBasis;
};

export type DraftStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};
type StorageError = { status: 'storage-error'; reason: 'permission' | 'quota' | 'unknown' };
export type DraftLoadResult =
  | { status: 'loaded'; draft: PurchaseDraft }
  | { status: 'empty' | 'corrupt' }
  | { status: 'unsupported-version'; version: number }
  | StorageError;
export type DraftSaveResult = { status: 'saved' | 'invalid-draft' } | StorageError;

export const PURCHASE_DRAFT_KEY = 'pumuitalk.purchase-request.draft';
const VERSION = 1;
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const string = (value: unknown): value is string => typeof value === 'string';
const nullableString = (value: unknown) => value === null || string(value);
const integer = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const nullableInteger = (value: unknown) => value === null || integer(value);
const boolean = (value: unknown) => typeof value === 'boolean';
const oneOf = (...values: string[]) => (value: unknown) => string(value) && values.includes(value);

const evidence = (value: unknown) => record(value) && integer(value.start)
  && integer(value.end) && value.end >= value.start && string(value.kind);
const warningCode = oneOf('price', 'quantity', 'shipping', 'subtotal', 'selection', 'duplicate', 'boundary');
const warning = (value: unknown) => record(value) && warningCode(value.code) && string(value.message)
  && (value.evidence === undefined || evidence(value.evidence));
const arrayOf = (check: (value: unknown) => boolean) => (value: unknown) =>
  Array.isArray(value) && value.every(check);

const itemFields = {
  id: string, importBatchId: string, shop: oneOf('gmarket', 'iscreammall', 'elevenst', 'yes24', 'emart', 'kyobo', 'coupang'),
  seller: nullableString, productId: nullableString, productName: string, option: nullableString,
  productUrl: nullableString, quantity: (value: unknown) => value === null || (integer(value) && value > 0),
  unit: nullableString, selected: boolean, originalUnitPrice: nullableInteger, discountedUnitPrice: nullableInteger,
  displayedOriginalAmount: nullableInteger, displayedPayableAmount: nullableInteger, discountAmount: nullableInteger,
  calculatedAmount: nullableInteger, priceSource: oneOf('unit', 'line-total', 'user', 'unknown'),
  priceVerified: boolean, shippingGroupId: nullableString, displayedShippingFee: nullableInteger,
  shippingType: oneOf('free', 'paid', 'conditional', 'bundle', 'unknown'), freeShippingThreshold: nullableInteger,
  shippingFeeConfirmed: boolean, budgetId: nullableString, budgetName: nullableString, purpose: nullableString,
  parentItemId: nullableString, importedAt: string, parserVersion: string, warnings: arrayOf(warning),
  sourceEvidence: arrayOf(evidence), userVerified: boolean,
  amountVerification: (value: unknown) => value === undefined
    || (record(value) && boolean(value.beforeCoupon) && boolean(value.afterCoupon)),
} satisfies Record<keyof PurchaseItem, (value: unknown) => boolean>;

const shippingGroup = (value: unknown) => record(value) && string(value.id)
  && itemFields.shop(value.shop) && nullableString(value.seller) && arrayOf(string)(value.itemIds)
  && nullableInteger(value.displayedFee) && nullableInteger(value.expectedFee)
  && nullableInteger(value.freeShippingThreshold) && nullableInteger(value.confirmedFee)
  && nullableString(value.confirmedAt) && nullableString(value.budgetId);

const shippingConfirmation = (value: unknown) => record(value) && string(value.groupId)
  && integer(value.fee) && nullableString(value.budgetId) && string(value.confirmedAt) && string(value.basis);

const shippingDeferral = (value: unknown) => record(value) && string(value.key) && string(value.basis);

function isDraft(value: unknown): value is PurchaseDraft {
  const budget = (candidate: unknown) => record(candidate) && nullableString(candidate.id) && string(candidate.name);
  return record(value) && string(value.purpose) && string(value.requestNumber)
    && (value.requestDepartment == null || isRequestDepartment(value.requestDepartment))
    && (value.shippingGroups === undefined || arrayOf(shippingGroup)(value.shippingGroups))
    && (value.shippingConfirmations === undefined || arrayOf(shippingConfirmation)(value.shippingConfirmations))
    && (value.shippingDeferrals === undefined || arrayOf(shippingDeferral)(value.shippingDeferrals))
    && (value.priceBasis === undefined || oneOf('before-coupon', 'after-coupon')(value.priceBasis))
    && arrayOf(budget)(value.recentBudgets) && arrayOf(budget)(value.favoriteBudgets)
    && arrayOf(item => record(item) && Object.entries(itemFields).every(([key, check]) => check(item[key])))(value.items);
}

function snapshot(draft: PurchaseDraft): PurchaseDraft {
  const copyEvidence = ({ start, end, kind }: PurchaseItem['sourceEvidence'][number]) => ({ start, end, kind });
  const copyBudget = ({ id, name }: DraftBudget) => ({ id, name });
  return {
    items: draft.items.map(item => {
      const fields = Object.keys(itemFields) as (keyof PurchaseItem)[];
      const copy = Object.fromEntries(fields.map(key => [key, item[key]])) as unknown as PurchaseItem;
      copy.warnings = item.warnings.map(({ code, message, evidence }) =>
        evidence ? { code, message, evidence: copyEvidence(evidence) } : { code, message });
      copy.sourceEvidence = item.sourceEvidence.map(copyEvidence);
      // 선택 필드는 없으면 속성 자체를 두지 않는다.
      if (item.amountVerification === undefined) delete copy.amountVerification;
      else {
        const { beforeCoupon, afterCoupon } = item.amountVerification;
        copy.amountVerification = { beforeCoupon, afterCoupon };
      }
      return copy;
    }),
    purpose: draft.purpose,
    recentBudgets: draft.recentBudgets.map(copyBudget),
    favoriteBudgets: draft.favoriteBudgets.map(copyBudget),
    requestNumber: draft.requestNumber,
    ...(draft.requestDepartment !== undefined ? { requestDepartment: draft.requestDepartment } : {}),
    ...(draft.priceBasis !== undefined ? { priceBasis: draft.priceBasis } : {}),
    ...(draft.shippingConfirmations === undefined ? {} : {
      shippingConfirmations: draft.shippingConfirmations.map(({ groupId, fee, budgetId, confirmedAt, basis }) => ({
        groupId, fee, budgetId, confirmedAt, basis,
      })),
    }),
    ...(draft.shippingDeferrals === undefined ? {} : {
      shippingDeferrals: draft.shippingDeferrals.map(({ key, basis }) => ({ key, basis })),
    }),
    ...(draft.shippingGroups === undefined ? {} : {
      shippingGroups: draft.shippingGroups.map(({ id, shop, seller, itemIds, displayedFee, expectedFee, freeShippingThreshold, confirmedFee, confirmedAt, budgetId }) => ({
        id, shop, seller, itemIds: [...itemIds], displayedFee, expectedFee, freeShippingThreshold, confirmedFee, confirmedAt, budgetId,
      })),
    }),
  };
}

function storageError(error: unknown): StorageError {
  const name = record(error) ? error.name : null;
  if (name === 'SecurityError' || name === 'NotAllowedError') return { status: 'storage-error', reason: 'permission' };
  if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED') return { status: 'storage-error', reason: 'quota' };
  return { status: 'storage-error', reason: 'unknown' };
}

export const createRequestNumber = (): string => `PT-${crypto.randomUUID()}`;

/** 새 요청: 새 요청번호로 품목·목적·배송비를 비운다. 예산 목록과 요청 부서는 유지한다. 저장은 호출자가 한다. */
export function startNewRequestDraft(draft: PurchaseDraft, requestNumber: string = createRequestNumber()): PurchaseDraft {
  return { ...draft, items: [], purpose: '', requestNumber, shippingGroups: [], shippingConfirmations: [], shippingDeferrals: [] };
}

// 접근 자체가 거부될 수 있는 window.localStorage는 함수로 전달할 수 있다.
export function createPurchaseDraftStore(adapter: DraftStorage | (() => DraftStorage)) {
  const storage = () => typeof adapter === 'function' ? adapter() : adapter;
  return {
    save(draft: PurchaseDraft): DraftSaveResult {
      if (!isDraft(draft)) return { status: 'invalid-draft' };
      try {
        storage().setItem(PURCHASE_DRAFT_KEY, JSON.stringify({ version: VERSION, draft: snapshot(draft) }));
        return { status: 'saved' };
      } catch (error) {
        return storageError(error);
      }
    },
    load(): DraftLoadResult {
      let raw: string | null;
      try {
        raw = storage().getItem(PURCHASE_DRAFT_KEY);
      } catch (error) {
        return storageError(error);
      }
      if (raw === null) return { status: 'empty' };
      try {
        const envelope: unknown = JSON.parse(raw);
        if (!record(envelope) || !integer(envelope.version)) return { status: 'corrupt' };
        if (envelope.version !== VERSION) return { status: 'unsupported-version', version: envelope.version };
        if (!isDraft(envelope.draft)) return { status: 'corrupt' };
        return { status: 'loaded', draft: snapshot(envelope.draft) };
      } catch {
        return { status: 'corrupt' };
      }
    },
  };
}
