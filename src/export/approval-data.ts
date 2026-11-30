// 내보내기 전 검토(evaluateExportSelection) 결과로 품의 내보내기 표를 만든다. XLSX·TSV 직렬화는 다른 모듈이 맡는다.
import { requestDepartmentLabel } from '../domain/purchase/request-department.ts';
import type { ExportReview, ReviewableVersion, WarningCode } from '../domain/approval/review.ts';
import type { MessageAmount, MessageShippingGroup } from '../messenger/index.ts';

export type ApprovalExportCell = string | number | null;
export type ApprovalExportSheet = { name: string; rows: readonly (readonly ApprovalExportCell[])[] };
export type ApprovalExportWorkbook = { sheets: readonly ApprovalExportSheet[] };

export const APPROVAL_SHEET_NAMES = ['품의 품목', '합계', '검토 경고'] as const;
export const ITEM_SHEET_HEADER = [
  '번호', '요청번호', '요청자', '요청 부서', '수신 시각', '예산', '목적', '쇼핑몰', '업체', '상품', '옵션',
  '단위', '수량', '단가', '상품금액', '금액 상태', '배송', '배송비', 'URL', '비고',
] as const;
const SUMMARY_HEADER = ['항목', '금액', '건수'];
const WARNING_HEADER = ['구분', '요청번호', '품목 번호', '배송 그룹', '내용'];

export type BuildApprovalExportResult =
  | { ok: true; workbook: ApprovalExportWorkbook }
  | {
    ok: false;
    code: 'export-blocked' | 'version-missing' | 'shipping-mismatch';
    message: string;
    blockers?: ExportReview['blockers'];
    workbook?: undefined;
  };

const UNKNOWN = '미확인';
const shopLabels: Record<string, string> = { gmarket: 'G마켓', iscreammall: '아이스크림몰', elevenst: '11번가', yes24: 'YES24', emart: '이마트몰', kyobo: '교보문고', coupang: '쿠팡' };
const warningLabels: Record<WarningCode, string> = {
  'receive-time-unknown': '수신 시각 미확인',
  'shipping-unconfirmed': '배송비 미확정',
  'shipping-partial-selection': '배송 그룹 일부 선택',
  'amount-unconfirmed': '금액 확인 전',
  'amount-unknown': '금액 미확인',
};
const statusLabel = (amount: MessageAmount) =>
  amount.value === null ? '미확인' : amount.status === 'confirmed' ? '확인' : '확인 전';
const won = (value: number) => `${value.toLocaleString('ko-KR')}원`;

// 수신 시각은 한국 표준시로 'YYYY-MM-DD HH:mm:ss'로 쓴다.
const kst = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
function receiveTimeText(receivedAt: string | null, known: boolean): string {
  if (!known || receivedAt === null) return UNKNOWN;
  const time = Date.parse(receivedAt);
  return Number.isNaN(time) ? UNKNOWN : kst.format(new Date(time));
}

function itemShippingText(shipping: { kind: 'group'; groupLabel: string } | { kind: 'item'; fee: MessageAmount }): string {
  if (shipping.kind === 'group') return `그룹 ${shipping.groupLabel}`;
  const { fee } = shipping;
  if (fee.value === null) return '개별 미확인';
  const text = fee.value === 0 ? '무료' : won(fee.value);
  return fee.status === 'confirmed' ? `개별 ${text}` : `개별 ${text} (확인 전)`;
}

/**
 * 내보내기 표를 만든다. canExport=false면 만들지 않는다.
 * 품목 행에는 배송비를 넣지 않고, 선택 품목이 속한 배송 그룹마다 '배송비' 행을 한 번 둔다.
 * 확정된 그룹만 배송비 숫자를 쓰며, 그 합은 검토 결과의 확정 배송비와 같아야 한다.
 */
export function buildApprovalExportWorkbook(
  review: ExportReview,
  versions: readonly ReviewableVersion[],
  options: { requesters?: Readonly<Record<string, string>> } = {},
): BuildApprovalExportResult {
  if (!review.canExport) {
    return { ok: false, code: 'export-blocked', message: '검토 차단 사유가 있어 내보낼 수 없습니다.', blockers: review.blockers };
  }
  const byId = new Map(versions.map((version) => [version.versionId, version]));
  const order: string[] = [];
  for (const line of review.lines) {
    if (!byId.has(line.versionId)) {
      return { ok: false, code: 'version-missing', message: '검토 결과의 요청 버전을 찾을 수 없습니다.' };
    }
    if (!order.includes(line.versionId)) order.push(line.versionId);
  }

  const itemRows: ApprovalExportCell[][] = [[...ITEM_SHEET_HEADER]];
  let number = 0;
  let shippingSum = 0;
  for (const versionId of order) {
    const version = byId.get(versionId) as ReviewableVersion;
    const lines = review.lines.filter((line) => line.versionId === versionId);
    const requester = options.requesters?.[versionId]?.trim() || UNKNOWN;
    const receivedText = receiveTimeText(version.receivedAt, lines[0].receiveTimeKnown);
    const purpose = version.message?.purpose ?? null;
    const department = version.requestDepartmentNeedsReview ? '확인 필요' : requestDepartmentLabel(version.message?.requestDepartment);
    const common = (budget: string | null) => [version.requestId, requester, department, receivedText, budget, purpose];
    for (const { item, budgetName, budgetId } of lines) {
      number++;
      itemRows.push([
        number, ...common(budgetName ?? (budgetId === null ? '예산 미지정' : budgetId)),
        item.shop === null ? UNKNOWN : shopLabels[item.shop], item.seller, item.productName, item.option,
        item.unit, item.quantity, item.unitPrice.value, item.amount.value, statusLabel(item.amount),
        itemShippingText(item.shipping), null, item.productUrl, null,
      ]);
    }
    // 이 버전에서 선택된 품목이 하나라도 속한 배송 그룹만 한 번씩 쓴다.
    const chosen = new Set(lines.map((line) => line.item.number));
    const groups: MessageShippingGroup[] = version.message?.shippingGroups ?? [];
    for (const group of groups) {
      const picked = group.itemNumbers.filter((n) => chosen.has(n));
      if (picked.length === 0) continue;
      const confirmed = group.fee.status === 'confirmed' && group.fee.value !== null;
      const notes = [`품목 ${picked.join(', ')}`, `부담 예산 ${group.budgetName ?? '미지정'}`];
      if (!confirmed && group.fee.value !== null) notes.push(`표시 ${won(group.fee.value)}`);
      if (!confirmed) notes.push('미확정, 합계 제외');
      if (confirmed && picked.length < group.itemNumbers.length) notes.push('그룹 일부만 선택');
      if (confirmed) shippingSum += group.fee.value as number;
      itemRows.push([
        null, ...common(group.budgetName), null, group.seller, '배송비', null,
        null, null, null, null, statusLabel(group.fee),
        `그룹 ${group.label}`, confirmed ? group.fee.value : null, null, notes.join(' · '),
      ]);
    }
  }
  if (shippingSum !== review.totals.shippingConfirmed) {
    return { ok: false, code: 'shipping-mismatch', message: '확정 배송비 합계가 검토 결과와 다릅니다.' };
  }

  const t = review.totals;
  const summaryRows: ApprovalExportCell[][] = [
    SUMMARY_HEADER,
    ['확인 상품금액', t.confirmedAmount, null],
    ['확인 전 상품금액 (합계 제외)', t.unconfirmedAmount, t.unconfirmedCount],
    ['미확인 상품금액 (합계 제외)', null, t.unknownAmountCount],
    ['확정 배송비', t.shippingConfirmed, t.shippingConfirmedGroups],
    ['미확정 배송 그룹 (합계 제외)', null, t.shippingUnconfirmedGroups],
    ['확인 합계', t.confirmedTotal, null],
  ];
  const warningRows: ApprovalExportCell[][] = [
    WARNING_HEADER,
    ...review.warnings.map((warning) => [
      warningLabels[warning.code] ?? warning.code, warning.requestId ?? null, warning.itemNumber ?? null,
      warning.groupLabel ?? null, warning.detail,
    ]),
  ];
  return {
    ok: true,
    workbook: {
      sheets: [
        { name: APPROVAL_SHEET_NAMES[0], rows: itemRows },
        { name: APPROVAL_SHEET_NAMES[1], rows: summaryRows },
        { name: APPROVAL_SHEET_NAMES[2], rows: warningRows },
      ],
    },
  };
}
