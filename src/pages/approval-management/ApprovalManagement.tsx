import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { classifyReceivedMessages } from '../../domain/approval/index.ts';
import { evaluateExportSelection, toReviewableVersion } from '../../domain/approval/review.ts';
import type { ExportReview, ExportSelection, ReviewDecision } from '../../domain/approval/review.ts';
import type { ClassifiedMessage, ReceivedMessage } from '../../domain/approval/index.ts';
import { approvalItemProgressKey, createApprovalProgressStore, markApprovalItem } from '../../storage/approval-progress.ts';
import { requestDepartmentLabel } from '../../domain/purchase/request-department.ts';
import { CartComparison } from './cart-comparison/CartComparison.tsx';
import { ApprovalExportActions } from './ApprovalExportActions.tsx';
import './approval-management.css';

export type ApprovalManagementProps = {
  messages: readonly { message: ReceivedMessage; receivedAt: string | null }[];
};

type Accepted = Extract<ClassifiedMessage, { status: 'new' | 'review' | 'resend' }>;
type Request = ApprovalManagementProps['messages'][number] & { versionId: string; classified: Accepted };
const statusLabels = { new: '신규', review: '검토 필요', resend: '재전송' };
const statusClasses = { new: 'new', review: 'review', resend: 'dup' };
const emptyNumbers: readonly number[] = [];
const progressStore = createApprovalProgressStore(() => window.localStorage);

function parsedMessage(request: Request) {
  const result = request.classified.parse;
  return result.status === 'not-purchase' ? null : result.message;
}

function requestTitle(request: Request) {
  return request.message.title?.trim() || parsedMessage(request)?.purpose || '제목 미확인';
}

function receivedTime(request: Request) {
  const value = request.receivedAt?.trim();
  return value && !Number.isNaN(Date.parse(value)) ? value : '미확인';
}

export type ProductLinkState =
  | { status: 'none' }
  | { status: 'safe'; href: string; host: string }
  | { status: 'unsafe' };

/** 수신 품목 URL을 검사해 안전한 http/https 주소만 링크 대상으로 허용한다. 자동 접속하지 않는다. */
export function classifyProductUrl(raw: string | null): ProductLinkState {
  if (raw === null) return { status: 'none' };
  const trimmed = raw.trim();
  if (trimmed === '') return { status: 'none' };
  if (/[\u0000-\u0020\u007f]/.test(raw)) return { status: 'unsafe' };
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return { status: 'unsafe' };
    if (url.username !== '' || url.password !== '') return { status: 'unsafe' };
    if (!url.hostname) return { status: 'unsafe' };
    return { status: 'safe', href: url.href, host: url.hostname };
  } catch {
    return { status: 'unsafe' };
  }
}

function ItemProductLink({ itemNumber, productName, rawUrl }: {
  itemNumber: number; productName: string; rawUrl: string | null;
}) {
  const link = classifyProductUrl(rawUrl);
  if (link.status === 'none') return <span className="am-sub">링크 없음</span>;
  if (link.status === 'unsafe') return <span className="am-sub am-item-link--unsafe">링크 확인 필요 (열 수 없는 주소)</span>;
  return <a className="am-item-link" href={link.href} target="_blank" rel="noopener noreferrer"
    aria-label={`${itemNumber}번 ${productName} 상품 링크 열기 (${link.host}, 새 탭)`}>상품 링크 열기 <span aria-hidden="true">↗</span></a>;
}

export function RequestChips({ request, completed, selectedCount = 0 }: {
  request: Request; completed: ReadonlySet<string>; selectedCount?: number;
}) {
  const { status, warnings, checksum } = request.classified;
  const items = parsedMessage(request)?.budgets.flatMap(budget => budget.items) ?? [];
  const done = items.filter(item => completed.has(approvalItemProgressKey(request.versionId, checksum, item.number))).length;
  return <span className="am-chips">
    <span className={'am-chip am-chip--' + statusClasses[status]}>{statusLabels[status]}</span>
    {status !== 'resend' && warnings.some(warning => warning.code === 'resend') && <span className="am-chip am-chip--dup">재전송</span>}
    {receivedTime(request) === '미확인' && <span className="am-chip am-chip--notime">수신 시각 미확인</span>}
    {selectedCount > 0 && <span className="am-chip am-chip--new">내보내기 선택 {selectedCount}개</span>}
    {items.length > 0 && <span className={`am-chip${done === items.length ? ' am-chip--ok' : ''}`}>{"처리 " + done + "/" + items.length + "개"}</span>}
  </span>;
}

function RequestDetail({ request, itemNumbers, decision, onToggle, onDecision, headingRef, completed, onProgress }: {
  request: Request;
  itemNumbers: readonly number[];
  decision: ReviewDecision | undefined;
  onToggle: (numbers: readonly number[]) => void;
  onDecision: (field: 'reviewConfirmed' | 'resendConfirmed', checked: boolean) => void;
  headingRef: React.Ref<HTMLHeadingElement>;
  completed: ReadonlySet<string>;
  onProgress: (key: string, checked: boolean) => void;
}) {
  const { classified } = request;
  const parsed = parsedMessage(request);
  const invalidDepartment = classified.parse.status === 'review'
    && classified.parse.reasons.some(reason => reason.code === 'unsupported-department');
  const department = invalidDepartment ? '확인 필요' : requestDepartmentLabel(parsed?.requestDepartment);
  const headingId = useId();
  const compareId = useId();
  const itemCount = parsed?.budgets.reduce((count, budget) => count + budget.items.length, 0) ?? 0;
  const needsReview = classified.status === 'review';
  const needsResend = classified.warnings.some(warning => warning.code === 'resend');
  const openCompare = needsReview || !parsed || itemCount === 0;
  const toggle = (numbers: readonly number[], checked: boolean) => onToggle(checked
    ? [...new Set([...itemNumbers, ...numbers])]
    : itemNumbers.filter(number => !numbers.includes(number)));

  return <section className="am-panel am-detail" aria-labelledby={headingId}>
    <h2 id={headingId} ref={headingRef} tabIndex={-1}>{requestTitle(request)}</h2>
    <RequestChips request={request} completed={completed} selectedCount={itemNumbers.length} />
    <dl className="am-facts">
      <div className="am-fact"><dt>요청번호</dt><dd>{classified.requestId ?? '미확인'}</dd></div>
      <div className="am-fact"><dt>요청 부서</dt><dd>{department}</dd></div>
      <div className="am-fact"><dt>수신 시각</dt><dd>{receivedTime(request)}</dd></div>
      <div className="am-fact"><dt>파싱 품목</dt><dd>{itemCount}개</dd></div>
    </dl>
    {(needsReview || classified.warnings.length > 0) && <div className="am-banner am-banner--warn">
      <ul>
        {classified.reviewReasons.map(reason => <li key={reason.code}>{reason.detail}</li>)}
        {classified.warnings.map(warning => <li key={warning.code}>{warning.detail}</li>)}
      </ul>
      {needsReview && <label className="am-banner__check">
        <input type="checkbox" checked={decision?.reviewConfirmed ?? false} onChange={event => onDecision('reviewConfirmed', event.target.checked)} />
        검토 내용 확인
      </label>}
      {needsResend && <label className="am-banner__check">
        <input type="checkbox" checked={decision?.resendConfirmed ?? false} onChange={event => onDecision('resendConfirmed', event.target.checked)} />
        재전송 확인
      </label>}
    </div>}
    {itemCount > 0 && <p className="am-sub">내보내기 선택은 이번 내보내기 작업용(새로고침 시 초기화)이며, 처리 완료는 이 브라우저에 저장됩니다.</p>}
    {parsed?.budgets.map((budget, index) => {
      const name = budget.budgetName ?? '예산 미지정';
      const numbers = budget.items.map(item => item.number);
      return <section className="am-bgroup" aria-label={name} key={index}>
        <div className="am-bhead"><label>
          <input type="checkbox" checked={numbers.length > 0 && numbers.every(number => itemNumbers.includes(number))}
            disabled={numbers.length === 0} onChange={event => toggle(numbers, event.target.checked)} />
          {name} 품목 전체 선택</label><span className="am-bsum">{numbers.length}개</span></div>
        <table className="am-items" aria-label={name + ' 품목'}>
          <thead><tr><th scope="col">내보내기 선택</th><th scope="col">상품명</th><th scope="col">수량</th><th scope="col">상품금액</th><th scope="col">처리 상태</th></tr></thead>
          <tbody>{budget.items.map(item => {
            const progressKey = approvalItemProgressKey(request.versionId, classified.checksum, item.number);
            const done = completed.has(progressKey);
            return <tr key={item.number} className={item.amount.status !== 'confirmed' ? 'am-flag' : undefined}>
            <td className="am-sel" data-l="내보내기 선택"><input type="checkbox" aria-label={item.number + '번 ' + item.productName + ' 내보내기 선택'}
              checked={itemNumbers.includes(item.number)} onChange={event => toggle([item.number], event.target.checked)} /></td>
            <td data-l="상품명"><span className="am-name">{item.productName}</span>{item.option && <span className="am-sub">{item.option}</span>}<ItemProductLink itemNumber={item.number} productName={item.productName} rawUrl={item.productUrl} /></td>
            <td className="am-num" data-l="수량">{item.quantity === null ? '미확인' : item.quantity + (item.unit ?? '')}</td>
            <td className="am-num" data-l="상품금액">{item.amount.value === null ? '미확인' : item.amount.value.toLocaleString('ko-KR') + '원'}
              {item.amount.status === 'unconfirmed' && <span className="am-sub">확인 전</span>}</td>
            <td data-l="처리 상태"><label className="am-item-progress"><input type="checkbox"
              aria-label={`${item.number}번 ${item.productName} 처리 완료`} checked={done}
              onChange={event => onProgress(progressKey, event.target.checked)} />{done ? '처리 완료' : '미처리'}</label></td>
          </tr>; })}</tbody>
        </table>
      </section>;
    })}
    {!!parsed?.shippingGroups.length && <section aria-label="배송 그룹">
      <h3>배송 그룹</h3>
      <ul className="am-ship-list">{parsed.shippingGroups.map(group => {
        const feeText = group.fee.value === null ? null : group.fee.value.toLocaleString('ko-KR') + '원';
        const confirmed = group.fee.status === 'confirmed' && feeText !== null;
        return <li className="am-fact" key={group.label}>
          <strong>{group.label} · {group.seller ?? '업체 미확인'}</strong>
          <p>배송비 {confirmed ? '확정 ' + feeText : '미확인' + (feeText === null ? '' : ' · 참고 ' + feeText)}</p>
          <p>부담 예산 {group.budgetName ?? group.budgetId ?? '미지정'}</p>
          <p>품목 번호 {group.itemNumbers.join(', ') || '미확인'}</p>
        </li>;
      })}</ul>
    </section>}
    <details key={request.versionId} className="am-compare" open={openCompare}>
      <summary id={compareId}>원문과 파싱 결과 비교{openCompare ? ' (확인 필요)' : ' (펼쳐서 보기)'}</summary>
      <div className="am-cmp-grid">
        <div className="am-cmp-col"><h4>수신 원문</h4><p className="am-sub" id={compareId + '-raw-note'}>원문은 수정·검증 없이 그대로 표시됩니다.</p><pre className="am-raw" aria-describedby={compareId + '-raw-note'}>{request.message.body}</pre></div>
        <div className="am-cmp-col"><h4>파싱 결과</h4>
          {parsed ? <dl className="am-parsed">
            <div><dt>구매 목적</dt><dd>{parsed.purpose}</dd></div>
            <div><dt>요청 부서</dt><dd>{department}</dd></div>
            <div><dt>요청번호</dt><dd>{parsed.requestId}</dd></div>
            <div><dt>형식</dt><dd>{parsed.formatVersion}</dd></div>
            <div><dt>품목</dt><dd>{itemCount}개</dd></div>
          </dl> : <p>해석된 요청 정보가 없습니다.</p>}
        </div>
      </div>
    </details>
    {itemCount > 0 && parsed && <CartComparison versionId={request.versionId}
      messageItems={parsed.budgets.flatMap(budget => budget.items)} messageShippingGroups={parsed.shippingGroups} />}
  </section>;
}

export function ExportIssues({ label, issues, sources, onOpen }: {
  label: string;
  issues: ExportReview['blockers'] | ExportReview['warnings'];
  sources: readonly { versionId: string; requestId: string | null; receivedAt: string; title: string }[];
  onOpen: (versionId: string) => void;
}) {
  if (!issues.length) return null;
  return <ul aria-label={label}>{issues.map((issue, index) => {
    const relevant = sources.filter(source => issue.versionId !== undefined
      ? source.versionId === issue.versionId
      : issue.requestId != null && source.requestId === issue.requestId);
    return <li key={index}>
      {issue.detail}
      {relevant.length === 0 ? <p>출처 요청번호 {issue.requestId ?? '해당 없음'} · 수신 시각 해당 없음</p> : relevant.map(source =>
        <p key={source.versionId}>출처 요청번호 {source.requestId ?? '미확인'} · 수신 시각 {source.receivedAt}{' '}
          <button className="am-btn am-btn--link" type="button"
            aria-label={`요청 열기 · ${source.title} · ${source.requestId ?? '요청번호 미확인'} · ${source.receivedAt}`}
            onClick={() => onOpen(source.versionId)}>요청 열기</button>
        </p>)}
    </li>;
  })}</ul>;
}

export function ApprovalManagement({ messages }: ApprovalManagementProps) {
  const [openedRequest, setOpenedRequest] = useState<{ versionId: string } | null>(null);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (openedRequest) detailHeading.current?.focus();
  }, [openedRequest]);
  const openRequest = (versionId: string) => setOpenedRequest({ versionId });
  const [selections, setSelections] = useState<ExportSelection[]>([]);
  const [decisions, setDecisions] = useState<ReviewDecision[]>([]);
  const [initialProgress] = useState(() => progressStore.load());
  const [completed, setCompleted] = useState(initialProgress.keys);
  const [progressError, setProgressError] = useState(initialProgress.ok ? '' : '저장된 처리 상태를 불러오지 못했습니다.');
  function updateProgress(key: string, checked: boolean) {
    const next = markApprovalItem(completed, key, checked);
    setCompleted(next);
    setProgressError(progressStore.save(next) ? '' : '처리 상태를 이 브라우저에 저장하지 못했습니다.');
  }
  const headingId = useId();
  const requests = useMemo(() => classifyReceivedMessages(messages.map(entry => entry.message), [], { titleFallback: 'none' })
    .flatMap((classified, index): Request[] => {
      if (classified.status !== 'new' && classified.status !== 'review' && classified.status !== 'resend') return [];
      return [{ ...messages[index], classified, versionId: JSON.stringify([classified.sourceId, classified.messageKey]) }];
    }), [messages]);
  const active = requests.find(request => request.versionId === openedRequest?.versionId) ?? requests[0];
  const selected = requests.flatMap(request => {
    const numbers = selections.find(selection => selection.versionId === request.versionId)?.itemNumbers;
    const available = parsedMessage(request)?.budgets.flatMap(budget => budget.items.map(item => item.number)) ?? [];
    const itemNumbers = numbers?.filter(number => available.includes(number)) ?? [];
    return itemNumbers.length ? [{ request, itemNumbers }] : [];
  });
  const versions = requests.flatMap(request => {
    const version = toReviewableVersion(request.classified, request.versionId, request.receivedAt);
    return version ? [version] : [];
  });
  const review = evaluateExportSelection(versions, selected.map(({ request, itemNumbers }) => ({ versionId: request.versionId, itemNumbers })), decisions);
  const issueSources = selected.map(({ request }) => ({
    versionId: request.versionId, requestId: request.classified.requestId,
    receivedAt: receivedTime(request), title: requestTitle(request),
  }));

  return <section className="am-page" aria-labelledby={headingId}>
    <header className="am-head"><h1 id={headingId}>수신 품의 관리</h1></header>
    <div className="am-grid">
      <section className="am-panel">
        <h2>수신 목록</h2>
        <p>처리 완료는 담당자가 직접 표시합니다. 내보내기 선택과 별도로 저장됩니다.</p>
        {progressError && <p role="alert">{progressError}</p>}
        {requests.length === 0 ? <p>표시할 수신 품의가 없습니다.</p> : <ul className="am-inbox">
          {requests.map(request => <li key={request.versionId}>
            <button type="button" className="am-req" aria-current={active?.versionId === request.versionId}
              onClick={() => openRequest(request.versionId)}>
              <span className="am-req__row"><strong>{requestTitle(request)}</strong>
                <span className="am-req__no">{request.classified.requestId ?? '요청번호 미확인'}</span></span>
              <span className="am-req__meta">{receivedTime(request)}</span><RequestChips request={request} completed={completed}
                selectedCount={selected.find(entry => entry.request.versionId === request.versionId)?.itemNumbers.length ?? 0} />
            </button>
          </li>)}
        </ul>}
      </section>
      {active && <RequestDetail key={active.versionId} request={active}
        headingRef={detailHeading}
        completed={completed}
        onProgress={updateProgress}
        itemNumbers={selected.find(entry => entry.request.versionId === active.versionId)?.itemNumbers ?? emptyNumbers}
        decision={decisions.find(entry => entry.versionId === active.versionId)}
        onToggle={itemNumbers => setSelections(previous => [
          ...previous.filter(selection => selection.versionId !== active.versionId),
          { versionId: active.versionId, itemNumbers },
        ])}
        onDecision={(field, checked) => setDecisions(previous => [
          ...previous.filter(decision => decision.versionId !== active.versionId),
          { ...previous.find(decision => decision.versionId === active.versionId), versionId: active.versionId, [field]: checked },
        ])}
      />}
    </div>
    <section className="am-export">
      <h2>내보내기 검토</h2>
      <p className="am-status" role="status">선택 품목 {review.lines.length}개 · 확인된 합계 {review.totals.confirmedTotal.toLocaleString('ko-KR')}원</p>
      <ExportIssues label="내보내기 전 확인 사항" issues={review.blockers} sources={issueSources} onOpen={openRequest} />
      <ExportIssues label="내보내기 참고 사항" issues={review.warnings} sources={issueSources} onOpen={openRequest} />
      {review.canExport && <p role="status">내보내기 전 검토를 통과했습니다.</p>}
      <ApprovalExportActions review={review} versions={versions} />
    </section>
  </section>;
}
