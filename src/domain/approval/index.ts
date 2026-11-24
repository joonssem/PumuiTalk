// 젠투 DB와 분리된 수신 요청 분류. DB 식별(sourceId)·메시지 키·본문 컬럼·제목 저장 방식은 호출자가 정한다.
import { parsePurchaseMessage } from '../../messenger/index.ts';
import type { ParsePurchaseMessageResult, ReviewCode } from '../../messenger/index.ts';

export type ReceivedMessage = {
  /** 외부에서 정한 수신 DB 식별값. */
  sourceId: string;
  /** 외부에서 정한 메시지 키. sourceId와 함께 중복 접수를 막는다. */
  messageKey: string;
  title: string | null;
  /** 외부에서 고른 본문 컬럼의 값. */
  body: string;
};

export type KnownMessage = {
  sourceId: string;
  messageKey: string;
  requestId: string | null;
  /** V1 끝 줄의 확인값. 없으면 null. */
  checksum: string | null;
};

export type ClassifyOptions = {
  /** 제목이 비었을 때 본문 첫 줄을 제목으로 볼지. 젠투 저장 방식 검증 결과에 따라 호출자가 정한다. */
  titleFallback: 'none' | 'body-first-line';
};

export type MessageRef = { sourceId: string; messageKey: string };

export type ApprovalReviewReason = {
  code: 'missing-title' | 'title-not-purchase' | 'body-not-purchase' | 'parse-review';
  detail: string;
  parseCodes?: ReviewCode[];
};

export type ApprovalWarning =
  | { code: 'resend'; detail: string; relatedMessages: MessageRef[]; contentChanged: boolean | null }
  | { code: 'title-differs'; detail: string };

type Accepted = {
  sourceId: string;
  messageKey: string;
  requestId: string | null;
  checksum: string | null;
  /** 본문이 품의 형식이 아니면(제목만 품의) status가 'not-purchase'인 결과가 들어간다. */
  parse: ParsePurchaseMessageResult;
  reviewReasons: ApprovalReviewReason[];
  warnings: ApprovalWarning[];
  relatedMessages: MessageRef[];
};

export type ClassifiedMessage =
  | { status: 'not-purchase'; sourceId: string; messageKey: string }
  | { status: 'invalid'; index: number; detail: string }
  | { status: 'duplicate'; sourceId: string; messageKey: string; duplicateOf: 'known' | 'batch' }
  | ({ status: 'new' | 'resend' | 'review' } & Accepted);

// 수신 제목 필터: NFKC 후 괄호 안 공백을 정리하고 (품의) 계열 괄호 변형을 받는다.
const PURCHASE_TITLE = /^\s*[(\[{<【]\s*품의\s*[)\]}>】]/;

export function isPurchaseTitle(title: string | null): boolean {
  return title !== null && PURCHASE_TITLE.test(title.normalize('NFKC'));
}

const firstLine = (text: string) => text.replace(/\r\n?/g, '\n').split('\n')[0];

function checksumOf(body: string): string | null {
  const matches = [...body.matchAll(/\[끝\] 품목 \d+개 · 확인값 ([0-9a-f]{8})/g)];
  return matches.length > 0 ? matches[matches.length - 1][1] : null;
}

const refKey = (sourceId: string, messageKey: string) => JSON.stringify([sourceId, messageKey]);
const validId = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';

/**
 * 수신 메시지를 분류한다. 같은 sourceId+messageKey는 자동으로 중복 처리하고,
 * 다른 메시지 키로 같은 V1 요청번호가 다시 오면 재전송 경고를 붙인다. 입력은 바꾸지 않는다.
 */
export function classifyReceivedMessages(
  incoming: readonly ReceivedMessage[],
  known: readonly KnownMessage[],
  options: ClassifyOptions,
): ClassifiedMessage[] {
  if (options?.titleFallback !== 'none' && options?.titleFallback !== 'body-first-line') {
    throw new TypeError('titleFallback 옵션을 지정해야 합니다.');
  }
  const seen = new Map<string, 'known' | 'batch'>();
  for (const record of known) seen.set(refKey(record.sourceId, record.messageKey), 'known');
  const byRequest = new Map<string, { ref: MessageRef; checksum: string | null }[]>();
  const remember = (requestId: string | null, ref: MessageRef, checksum: string | null) => {
    if (requestId === null) return;
    byRequest.set(requestId, [...(byRequest.get(requestId) ?? []), { ref, checksum }]);
  };
  for (const record of known) remember(record.requestId, { sourceId: record.sourceId, messageKey: record.messageKey }, record.checksum);

  return incoming.map((message, index): ClassifiedMessage => {
    if (!validId(message?.sourceId) || !validId(message?.messageKey) || typeof message.body !== 'string') {
      return { status: 'invalid', index, detail: 'sourceId, messageKey, body가 필요합니다.' };
    }
    const { sourceId, messageKey } = message;
    const key = refKey(sourceId, messageKey);
    const previous = seen.get(key);
    if (previous) return { status: 'duplicate', sourceId, messageKey, duplicateOf: previous };
    seen.set(key, 'batch');

    const rawTitle = message.title === null || message.title.trim() === '' ? null : message.title;
    const effectiveTitle = rawTitle ?? (options.titleFallback === 'body-first-line' ? firstLine(message.body) : null);
    const titleOk = isPurchaseTitle(effectiveTitle);
    const parse = parsePurchaseMessage(message.body);
    if (!titleOk && parse.status === 'not-purchase') {
      // 품의가 아닌 일반 메시지는 본문을 결과에 남기지 않는다.
      return { status: 'not-purchase', sourceId, messageKey };
    }

    const reviewReasons: ApprovalReviewReason[] = [];
    const warnings: ApprovalWarning[] = [];
    if (effectiveTitle === null) {
      reviewReasons.push({ code: 'missing-title', detail: '제목이 비어 있어 품의 제목을 확인할 수 없습니다.' });
    } else if (!titleOk) {
      reviewReasons.push({ code: 'title-not-purchase', detail: '제목이 (품의) 계열로 시작하지 않습니다.' });
    }
    if (parse.status === 'not-purchase') {
      reviewReasons.push({ code: 'body-not-purchase', detail: '제목은 품의지만 본문이 품의 메시지 형식으로 시작하지 않습니다.' });
    } else if (parse.status === 'review') {
      reviewReasons.push({
        code: 'parse-review', detail: '품의 메시지를 그대로 해석할 수 없어 검토가 필요합니다.',
        parseCodes: parse.reasons.map((reason) => reason.code),
      });
    }
    if (rawTitle !== null && titleOk && parse.status !== 'not-purchase'
      && rawTitle.trim() !== firstLine(message.body).trim()) {
      warnings.push({ code: 'title-differs', detail: '제목과 본문 첫 줄이 다릅니다.' });
    }

    const requestId = parse.status === 'not-purchase' ? null : parse.message?.requestId ?? null;
    const checksum = parse.status === 'not-purchase' ? null : checksumOf(message.body);
    const related = requestId === null ? [] : (byRequest.get(requestId) ?? []);
    const relatedMessages = related.map((entry) => entry.ref);
    if (related.length > 0) {
      const comparable = related.filter((entry) => entry.checksum !== null);
      const contentChanged = checksum === null || comparable.length === 0 ? null
        : comparable.some((entry) => entry.checksum !== checksum);
      warnings.push({
        code: 'resend',
        detail: `같은 요청번호가 다른 메시지로 ${related.length}번 접수되어 있습니다. 재전송인지 확인해 주세요.`,
        relatedMessages, contentChanged,
      });
    }
    remember(requestId, { sourceId, messageKey }, checksum);

    const status = reviewReasons.length > 0 ? 'review' : related.length > 0 ? 'resend' : 'new';
    return { status, sourceId, messageKey, requestId, checksum, parse, reviewReasons, warnings, relatedMessages };
  });
}

/**
 * 접수 이력 후보를 만든다. 일반 메시지·중복·잘못된 입력은 null이다.
 * 호출자가 요청과 품목 저장에 성공한 뒤에만 이 후보를 접수 이력(known)으로 확정해야 한다.
 */
export function toKnownMessage(classified: ClassifiedMessage): KnownMessage | null {
  if (classified.status !== 'new' && classified.status !== 'resend' && classified.status !== 'review') return null;
  return {
    sourceId: classified.sourceId, messageKey: classified.messageKey,
    requestId: classified.requestId, checksum: classified.checksum,
  };
}
