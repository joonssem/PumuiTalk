import type { ReceivedMessage } from '../../domain/approval/index.ts';
import { isItemConfirmation, isShippingFeeConfirmation } from '../../domain/approval/confirmations.ts';
import type { ApprovalConfirmations, ItemConfirmation, ShippingFeeConfirmation } from '../../domain/approval/confirmations.ts';
import type { ExportSelection, ReviewDecision } from '../../domain/approval/review.ts';

export type ApprovalWorkspaceEntry = {
  message: ReceivedMessage;
  receivedAt: string | null;
};

export type ApprovalWorkspaceFileV1 = {
  format: 'pumuitalk-approval-workspace';
  version: 1;
  savedAt: string;
  messages: readonly ApprovalWorkspaceEntry[];
  selections: readonly ExportSelection[];
  decisions: readonly ReviewDecision[];
  completedKeys: readonly string[];
  /** 담당자가 확인한 수량·금액·배송비. 이 기능 이전의 파일에는 없다. */
  confirmations?: ApprovalConfirmations;
};

const FORMAT = 'pumuitalk-approval-workspace';
const VERSION = 1;
const MAX_FILE_BYTES = 10 * 1024 * 1024;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isString = (value: unknown): value is string => typeof value === 'string';
const isNullableString = (value: unknown): value is string | null => value === null || typeof value === 'string';
const isPositiveInt = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

export function createPastedMessageEntry(
  rawBody: string,
  titleInput: string,
  nowIso: string,
  messageKey: string,
): { ok: true; entry: ApprovalWorkspaceEntry } | { ok: false; message: string } {
  if (rawBody.trim() === '') {
    return { ok: false, message: '쿨메신저에서 복사한 품의 메시지를 먼저 붙여넣어 주세요.' };
  }
  const firstLine = rawBody.replace(/\r\n?/g, '\n').split('\n')[0]?.trim() || null;
  const title = titleInput.trim() || firstLine;
  return {
    ok: true,
    entry: {
      message: { sourceId: 'pasted', messageKey, title, body: rawBody },
      receivedAt: nowIso,
    },
  };
}

export function serializeApprovalWorkspace(input: Omit<ApprovalWorkspaceFileV1, 'format' | 'version'>): string {
  const payload: ApprovalWorkspaceFileV1 = {
    format: FORMAT,
    version: VERSION,
    savedAt: input.savedAt,
    messages: input.messages.map(({ message, receivedAt }) => ({
      message: {
        sourceId: message.sourceId,
        messageKey: message.messageKey,
        title: message.title,
        body: message.body,
      },
      receivedAt,
    })),
    selections: input.selections.map(({ versionId, itemNumbers }) => ({
      versionId,
      itemNumbers: [...itemNumbers],
    })),
    decisions: input.decisions.map(decision => ({
      versionId: decision.versionId,
      ...(decision.reviewConfirmed !== undefined ? { reviewConfirmed: decision.reviewConfirmed } : {}),
      ...(decision.resendConfirmed !== undefined ? { resendConfirmed: decision.resendConfirmed } : {}),
    })),
    completedKeys: [...input.completedKeys],
    ...(input.confirmations === undefined ? {} : { confirmations: {
      items: input.confirmations.items.map(({ versionId, itemNumber, quantity, amount }) => ({ versionId, itemNumber, quantity, amount })),
      shipping: input.confirmations.shipping.map(({ versionId, key, fee }) => ({ versionId, key, fee })),
    } }),
  };
  return JSON.stringify(payload, null, 2);
}

export type ParseWorkspaceResult =
  | { ok: true; workspace: ApprovalWorkspaceFileV1 }
  | { ok: false; code: 'too-large' | 'corrupt' | 'unsupported-version'; message: string };

export function parseApprovalWorkspace(rawText: string): ParseWorkspaceResult {
  if (rawText.length > MAX_FILE_BYTES) {
    return { ok: false, code: 'too-large', message: '작업 파일이 너무 큽니다. 파일 내용을 확인해 주세요.' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, code: 'corrupt', message: '작업 파일을 읽을 수 없습니다. 손상되었거나 JSON 형식이 아닙니다.' };
  }
  if (!isRecord(parsed) || parsed.format !== FORMAT || typeof parsed.version !== 'number') {
    return { ok: false, code: 'corrupt', message: '품의톡 작업 파일 형식이 아닙니다.' };
  }
  if (parsed.version !== VERSION) {
    return { ok: false, code: 'unsupported-version', message: '이 버전의 품의톡에서 열 수 없는 작업 파일입니다.' };
  }
  if (!isString(parsed.savedAt) || !Array.isArray(parsed.messages) || !Array.isArray(parsed.selections)
    || !Array.isArray(parsed.decisions) || !Array.isArray(parsed.completedKeys)) {
    return { ok: false, code: 'corrupt', message: '작업 파일의 필수 항목이 비어 있거나 잘못되었습니다.' };
  }

  const messages: ApprovalWorkspaceEntry[] = [];
  for (const entry of parsed.messages) {
    if (!isRecord(entry) || !isNullableString(entry.receivedAt) || !isRecord(entry.message)) {
      return { ok: false, code: 'corrupt', message: '작업 파일의 메시지 형식이 올바르지 않습니다.' };
    }
    const { sourceId, messageKey, title, body } = entry.message;
    if (!isString(sourceId) || !isString(messageKey) || !isNullableString(title) || !isString(body)) {
      return { ok: false, code: 'corrupt', message: '작업 파일의 메시지 필드가 손상되었습니다.' };
    }
    messages.push({ message: { sourceId, messageKey, title, body }, receivedAt: entry.receivedAt });
  }

  const selections: ExportSelection[] = [];
  for (const selection of parsed.selections) {
    if (!isRecord(selection) || !isString(selection.versionId) || !Array.isArray(selection.itemNumbers)
      || !selection.itemNumbers.every(isPositiveInt)) {
      return { ok: false, code: 'corrupt', message: '작업 파일의 선택 목록 형식이 올바르지 않습니다.' };
    }
    selections.push({ versionId: selection.versionId, itemNumbers: [...selection.itemNumbers] });
  }

  const decisions: ReviewDecision[] = [];
  for (const decision of parsed.decisions) {
    if (!isRecord(decision) || !isString(decision.versionId)
      || (decision.reviewConfirmed !== undefined && typeof decision.reviewConfirmed !== 'boolean')
      || (decision.resendConfirmed !== undefined && typeof decision.resendConfirmed !== 'boolean')) {
      return { ok: false, code: 'corrupt', message: '작업 파일의 검토 확인 형식이 올바르지 않습니다.' };
    }
    decisions.push({
      versionId: decision.versionId,
      ...(decision.reviewConfirmed !== undefined ? { reviewConfirmed: decision.reviewConfirmed } : {}),
      ...(decision.resendConfirmed !== undefined ? { resendConfirmed: decision.resendConfirmed } : {}),
    });
  }

  if (!parsed.completedKeys.every(isString)) {
    return { ok: false, code: 'corrupt', message: '작업 파일의 처리 완료 목록이 손상되었습니다.' };
  }

  let confirmations: ApprovalConfirmations | undefined;
  if (parsed.confirmations !== undefined) {
    const value = parsed.confirmations;
    if (!isRecord(value) || !Array.isArray(value.items) || !Array.isArray(value.shipping)
      || !value.items.every(entry => isRecord(entry) && isItemConfirmation(entry as ItemConfirmation))
      || !value.shipping.every(entry => isRecord(entry) && isShippingFeeConfirmation(entry as ShippingFeeConfirmation))) {
      return { ok: false, code: 'corrupt', message: '작업 파일의 금액·배송비 확인 형식이 올바르지 않습니다.' };
    }
    confirmations = {
      items: (value.items as ItemConfirmation[]).map(({ versionId, itemNumber, quantity, amount }) => ({ versionId, itemNumber, quantity, amount })),
      shipping: (value.shipping as ShippingFeeConfirmation[]).map(({ versionId, key, fee }) => ({ versionId, key, fee })),
    };
  }

  return {
    ok: true,
    workspace: {
      format: FORMAT,
      version: VERSION,
      savedAt: parsed.savedAt,
      messages,
      selections,
      decisions,
      completedKeys: [...parsed.completedKeys],
      ...(confirmations ? { confirmations } : {}),
    },
  };
}

const kstParts = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

export function workspaceFilename(now: Date): string {
  const [date, time] = kstParts.format(now).split(' ');
  return `품의작업_${date}_${time.replace(/:/g, '')}.json`;
}
