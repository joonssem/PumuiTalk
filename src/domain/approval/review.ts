// 내보내기 전 검토 정책. 선택한 요청 버전·품목과 담당자 확인 여부로 내보내기 가능 여부를 판정한다.
// TSV/XLSX 생성, 저장, 화면은 다루지 않는다.
import type { MessageItem, PurchaseMessageV1 } from '../../messenger/index.ts';
import type { ClassifiedMessage } from './index.ts';

export type ReviewableVersion = {
  versionId: string;
  requestId: string | null;
  status: 'new' | 'resend' | 'review';
  message: PurchaseMessageV1 | null;
  receivedAt: string | null;
  /** 검토 대상이면서 같은 요청번호가 이미 있는 경우처럼, status와 별개로 재전송 확인이 필요한지. */
  isResend?: boolean;
  requestDepartmentNeedsReview?: true;
};

export type ExportSelection = { versionId: string; itemNumbers: readonly number[] };
export type ReviewDecision = { versionId: string; reviewConfirmed?: boolean; resendConfirmed?: boolean };

export type BlockerCode =
  | 'empty-selection' | 'unknown-version' | 'duplicate-selection' | 'duplicate-request-version'
  | 'review-unconfirmed' | 'resend-unconfirmed' | 'not-structured' | 'unknown-item' | 'duplicate-item'
  | 'empty-item-selection';
export type WarningCode =
  | 'receive-time-unknown' | 'shipping-unconfirmed' | 'shipping-partial-selection' | 'amount-unconfirmed' | 'amount-unknown';

export type ReviewIssue<C extends string> = {
  code: C;
  detail: string;
  versionId?: string;
  requestId?: string | null;
  itemNumber?: number;
  groupLabel?: string;
};

export type ExportLine = {
  versionId: string;
  requestId: string | null;
  receivedAt: string | null;
  receiveTimeKnown: boolean;
  budgetId: string | null;
  budgetName: string | null;
  item: MessageItem;
};

export type ExportTotals = {
  confirmedAmount: number;
  unconfirmedAmount: number;
  unconfirmedCount: number;
  unknownAmountCount: number;
  shippingConfirmed: number;
  shippingConfirmedGroups: number;
  shippingUnconfirmedGroups: number;
  /** 확인 금액 + 확정 배송비. 확인 전·미확인 금액과 미확정 배송비는 넣지 않는다. */
  confirmedTotal: number;
};

export type ExportReview = {
  canExport: boolean;
  blockers: ReviewIssue<BlockerCode>[];
  warnings: ReviewIssue<WarningCode>[];
  lines: ExportLine[];
  totals: ExportTotals;
  /** 선택되지 않아 그대로 보존되는 버전(재전송 원본 포함). */
  preservedVersionIds: string[];
};

export function toReviewableVersion(
  classified: ClassifiedMessage,
  versionId: string,
  receivedAt: string | null,
): ReviewableVersion | null {
  if (classified.status !== 'new' && classified.status !== 'resend' && classified.status !== 'review') return null;
  return {
    versionId,
    requestId: classified.requestId,
    status: classified.status,
    message: classified.parse.status === 'not-purchase' ? null : classified.parse.message,
    receivedAt,
    isResend: classified.warnings.some((warning) => warning.code === 'resend'),
    ...(classified.parse.status === 'review' && classified.parse.reasons.some((reason) => reason.code === 'unsupported-department')
      ? { requestDepartmentNeedsReview: true } : {}),
  };
}

const knownTime = (value: string | null) => value !== null && value.trim() !== '' && !Number.isNaN(Date.parse(value));

function add(a: number, b: number): number {
  const sum = a + b;
  if (!Number.isSafeInteger(sum)) throw new RangeError('금액 합계가 안전한 정수 범위를 넘습니다.');
  return sum;
}

/**
 * 내보내기 전 검토. 차단 사유가 하나라도 있으면 canExport=false지만, 안내를 위해 lines·totals·warnings는 계산한다.
 * 입력은 바꾸지 않고, 선택하지 않은 버전은 삭제·병합하지 않는다.
 */
export function evaluateExportSelection(
  versions: readonly ReviewableVersion[],
  selections: readonly ExportSelection[],
  decisions: readonly ReviewDecision[] = [],
): ExportReview {
  const blockers: ReviewIssue<BlockerCode>[] = [];
  const warnings: ReviewIssue<WarningCode>[] = [];
  const lines: ExportLine[] = [];
  const totals: ExportTotals = {
    confirmedAmount: 0, unconfirmedAmount: 0, unconfirmedCount: 0, unknownAmountCount: 0,
    shippingConfirmed: 0, shippingConfirmedGroups: 0, shippingUnconfirmedGroups: 0, confirmedTotal: 0,
  };
  const byId = new Map(versions.map((version) => [version.versionId, version]));
  const decisionOf = (versionId: string) => [...decisions].reverse().find((d) => d.versionId === versionId);
  const selectedVersions = new Set<string>();
  const versionsByRequest = new Map<string, string[]>();

  for (const selection of selections) {
    const version = byId.get(selection.versionId);
    if (!version) {
      blockers.push({ code: 'unknown-version', versionId: selection.versionId, detail: '목록에 없는 요청 버전이 선택되었습니다.' });
      continue;
    }
    if (selectedVersions.has(version.versionId)) {
      blockers.push({ code: 'duplicate-selection', versionId: version.versionId, detail: '같은 요청 버전이 두 번 선택되었습니다.' });
      continue;
    }
    selectedVersions.add(version.versionId);
    const base = { versionId: version.versionId, requestId: version.requestId };
    if (selection.itemNumbers.length === 0) {
      blockers.push({ ...base, code: 'empty-item-selection', detail: '요청을 선택했지만 품목을 고르지 않았습니다.' });
    }
    if (version.requestId !== null) {
      versionsByRequest.set(version.requestId, [...(versionsByRequest.get(version.requestId) ?? []), version.versionId]);
    }
    const decision = decisionOf(version.versionId);
    if (version.status === 'review' && !decision?.reviewConfirmed) {
      blockers.push({ ...base, code: 'review-unconfirmed', detail: '검토가 필요한 요청을 아직 확인하지 않았습니다.' });
    }
    if ((version.status === 'resend' || version.isResend) && !decision?.resendConfirmed) {
      blockers.push({ ...base, code: 'resend-unconfirmed', detail: '재전송된 요청인지 아직 확인하지 않았습니다.' });
    }
    const receiveTimeKnown = knownTime(version.receivedAt);
    if (!receiveTimeKnown) {
      warnings.push({ ...base, code: 'receive-time-unknown', detail: '수신 시각을 확인할 수 없습니다.' });
    }
    const message = version.message;
    if (!message) {
      if (selection.itemNumbers.length > 0) {
        blockers.push({ ...base, code: 'not-structured', detail: '품목 구조를 읽지 못한 요청이라 품목을 선택할 수 없습니다. 원문을 보고 직접 입력해 주세요.' });
      }
      continue;
    }

    const items = new Map<number, { item: MessageItem; budgetId: string | null; budgetName: string | null }>();
    for (const budget of message.budgets) {
      for (const item of budget.items) items.set(item.number, { item, budgetId: budget.budgetId, budgetName: budget.budgetName });
    }
    const chosen = new Set<number>();
    for (const number of selection.itemNumbers) {
      if (chosen.has(number)) {
        blockers.push({ ...base, code: 'duplicate-item', itemNumber: number, detail: `${number}번 품목이 두 번 선택되었습니다.` });
        continue;
      }
      const entry = items.get(number);
      if (!entry) {
        blockers.push({ ...base, code: 'unknown-item', itemNumber: number, detail: `${number}번 품목이 요청에 없습니다.` });
        continue;
      }
      chosen.add(number);
      const { item } = entry;
      lines.push({ ...base, receivedAt: version.receivedAt, receiveTimeKnown, budgetId: entry.budgetId, budgetName: entry.budgetName, item });
      if (item.amount.value === null) {
        totals.unknownAmountCount++;
        warnings.push({ ...base, code: 'amount-unknown', itemNumber: number, detail: `${number}번 품목의 상품금액이 미확인입니다.` });
      } else if (item.amount.status === 'confirmed') {
        totals.confirmedAmount = add(totals.confirmedAmount, item.amount.value);
      } else {
        totals.unconfirmedAmount = add(totals.unconfirmedAmount, item.amount.value);
        totals.unconfirmedCount++;
        warnings.push({ ...base, code: 'amount-unconfirmed', itemNumber: number, detail: `${number}번 품목의 상품금액이 확인 전입니다.` });
      }
      if (item.shipping.kind === 'item' && item.shipping.fee.status !== 'confirmed') {
        warnings.push({ ...base, code: 'shipping-unconfirmed', itemNumber: number, detail: `${number}번 품목의 배송비가 확정되지 않아 합계에서 뺐습니다.` });
      }
    }

    // 배송 그룹: 선택 품목이 하나라도 속한 그룹만 본다. 확정 배송비는 버전별 그룹당 한 번만 넣는다.
    for (const group of message.shippingGroups) {
      const picked = group.itemNumbers.filter((number) => chosen.has(number));
      if (picked.length === 0) continue;
      const groupBase = { ...base, groupLabel: group.label };
      if (group.fee.status === 'confirmed' && group.fee.value !== null) {
        totals.shippingConfirmed = add(totals.shippingConfirmed, group.fee.value);
        totals.shippingConfirmedGroups++;
        if (picked.length < group.itemNumbers.length) {
          warnings.push({ ...groupBase, code: 'shipping-partial-selection', detail: `배송 그룹 ${group.label}의 일부 품목만 선택했습니다. 배송비는 한 번 포함했으니 실제 금액을 확인해 주세요.` });
        }
      } else {
        totals.shippingUnconfirmedGroups++;
        warnings.push({ ...groupBase, code: 'shipping-unconfirmed', detail: `배송 그룹 ${group.label}의 배송비가 확정되지 않아 합계에서 뺐습니다.` });
      }
    }
  }

  for (const [requestId, ids] of versionsByRequest) {
    if (ids.length > 1) {
      blockers.push({ code: 'duplicate-request-version', requestId, detail: `요청번호 ${requestId}의 서로 다른 버전 ${ids.length}개가 함께 선택되었습니다. 하나만 선택해 주세요.` });
    }
  }
  if (lines.length === 0 && !blockers.some((b) => b.code === 'empty-selection')) {
    blockers.unshift({ code: 'empty-selection', detail: '내보낼 품목을 하나 이상 선택해 주세요.' });
  }
  totals.confirmedTotal = add(totals.confirmedAmount, totals.shippingConfirmed);
  return {
    canExport: blockers.length === 0,
    blockers,
    warnings,
    lines,
    totals,
    preservedVersionIds: versions.map((v) => v.versionId).filter((id) => !selectedVersions.has(id)),
  };
}
