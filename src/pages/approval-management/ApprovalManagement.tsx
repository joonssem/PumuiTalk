import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { classifyReceivedMessages } from '../../domain/approval/index.ts';
import { evaluateExportSelection, toReviewableVersion } from '../../domain/approval/review.ts';
import type { ExportReview, ExportSelection, ReviewDecision } from '../../domain/approval/review.ts';
import type { ClassifiedMessage, ReceivedMessage } from '../../domain/approval/index.ts';
import { approvalItemProgressKey, createApprovalProgressStore, markApprovalItem } from '../../storage/approval-progress.ts';
import { requestDepartmentLabel } from '../../domain/purchase/request-department.ts';
import { applyConfirmations, EMPTY_CONFIRMATIONS, shippingTargets } from '../../domain/approval/confirmations.ts';
import type { ApprovalConfirmations } from '../../domain/approval/confirmations.ts';
import { ItemConfirm, ShippingConfirm } from './ConfirmControls.tsx';
import { CartComparison } from './cart-comparison/CartComparison.tsx';
import { ApprovalExportActions } from './ApprovalExportActions.tsx';
import { EdufineActions } from './EdufineActions.tsx';
import { createPastedMessageEntry, parseApprovalWorkspace, serializeApprovalWorkspace, workspaceFilename } from './workspace-file.ts';
import type { ApprovalWorkspaceEntry } from './workspace-file.ts';
import { formatReceivedTime } from './received-time.ts';
import './approval-management.css';

export type ApprovalManagementProps = {
  messages?: readonly ApprovalWorkspaceEntry[];
  demoMessages?: readonly ApprovalWorkspaceEntry[];
};

type Accepted = Extract<ClassifiedMessage, { status: 'new' | 'review' | 'resend' }>;
type Request = ApprovalWorkspaceEntry & { versionId: string; classified: Accepted };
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
  return formatReceivedTime(request.receivedAt);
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

function RequestDetail({ request, itemNumbers, decision, onToggle, onDecision, headingRef, completed, onProgress, confirmations, onConfirmations }: {
  request: Request;
  itemNumbers: readonly number[];
  decision: ReviewDecision | undefined;
  onToggle: (numbers: readonly number[]) => void;
  onDecision: (field: 'reviewConfirmed' | 'resendConfirmed', checked: boolean) => void;
  headingRef: React.Ref<HTMLHeadingElement>;
  completed: ReadonlySet<string>;
  onProgress: (key: string, checked: boolean) => void;
  confirmations: ApprovalConfirmations;
  onConfirmations: (change: (previous: ApprovalConfirmations) => ApprovalConfirmations) => void;
}) {
  const { classified, versionId } = request;
  const parsed = parsedMessage(request);
  // 화면의 수량·금액은 담당자가 확인한 값으로 보여 주고, 받은 원문(parsed)은 그대로 둔다.
  const shown = parsed && applyConfirmations(parsed, versionId, confirmations);
  const targets = parsed ? shippingTargets(parsed) : [];
  const withoutItem = (previous: ApprovalConfirmations, number: number) => previous.items.filter(entry => entry.versionId !== versionId || entry.itemNumber !== number);
  const withoutFee = (previous: ApprovalConfirmations, key: string) => previous.shipping.filter(entry => entry.versionId !== versionId || entry.key !== key);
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
    {shown?.budgets.map((budget, index) => {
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
            return <tr key={item.number} className={item.amount.status !== 'confirmed' || item.quantity === null ? 'am-flag' : undefined}>
            <td className="am-sel" data-l="내보내기 선택"><input type="checkbox" aria-label={item.number + '번 ' + item.productName + ' 내보내기 선택'}
              checked={itemNumbers.includes(item.number)} onChange={event => toggle([item.number], event.target.checked)} /></td>
            <td data-l="상품명"><span className="am-name">{item.productName}</span>{item.option && <span className="am-sub">{item.option}</span>}<ItemProductLink itemNumber={item.number} productName={item.productName} rawUrl={item.productUrl} /></td>
            <td className="am-num" data-l="수량">{item.quantity === null ? '미확인' : item.quantity + (item.unit ?? '')}</td>
            <td className="am-num" data-l="상품금액">{item.amount.value === null ? '미확인' : item.amount.value.toLocaleString('ko-KR') + '원'}
              {item.amount.status === 'unconfirmed' && <span className="am-sub">▲ 확인 전</span>}
              <ItemConfirm item={item} edited={confirmations.items.some(entry => entry.versionId === versionId && entry.itemNumber === item.number)}
                onConfirm={(quantity, amount) => onConfirmations(previous => ({ ...previous, items: [...withoutItem(previous, item.number), { versionId, itemNumber: item.number, quantity, amount }] }))}
                onReset={() => onConfirmations(previous => ({ ...previous, items: withoutItem(previous, item.number) }))} /></td>
            <td data-l="처리 상태"><label className="am-item-progress"><input type="checkbox"
              aria-label={`${item.number}번 ${item.productName} 처리 완료`} checked={done}
              onChange={event => onProgress(progressKey, event.target.checked)} />{done ? '처리 완료' : '미처리'}</label></td>
          </tr>; })}</tbody>
        </table>
      </section>;
    })}
    {targets.length > 0 && <section aria-label="배송비 확인">
      <h3>배송비 확인</h3>
      <p className="am-sub">업체마다 실제 배송비를 확인하고 확정해 주세요. 적힌 금액은 장바구니에서 읽은 참고값입니다.</p>
      <ul className="am-ship-list">{targets.map(target => <ShippingConfirm key={target.key} target={target}
        confirmedFee={confirmations.shipping.find(entry => entry.versionId === versionId && entry.key === target.key)?.fee ?? null}
        onConfirm={fee => onConfirmations(previous => ({ ...previous, shipping: [...withoutFee(previous, target.key), { versionId, key: target.key, fee }] }))}
        onReset={() => onConfirmations(previous => ({ ...previous, shipping: withoutFee(previous, target.key) }))} />)}</ul>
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

/** 작업 파일을 불러온 뒤 포커스를 옮길 첫 요청의 versionId. 메시지가 없으면 null. */
export function firstWorkspaceVersionId(messages: readonly ApprovalWorkspaceEntry[]): string | null {
  const first = messages[0];
  return first ? JSON.stringify([first.message.sourceId, first.message.messageKey]) : null;
}

export function ApprovalManagement({ messages, demoMessages }: ApprovalManagementProps) {
  const [entries, setEntries] = useState<readonly ApprovalWorkspaceEntry[]>(() => [...(messages ?? [])]);
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteBody, setPasteBody] = useState('');
  const [workspaceNotice, setWorkspaceNotice] = useState('');
  const [workspaceError, setWorkspaceError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const openFileButtonRef = useRef<HTMLButtonElement>(null);
  const pasteTitleId = useId();
  const pasteBodyId = useId();
  const [openedRequest, setOpenedRequest] = useState<{ versionId: string } | null>(null);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (openedRequest) detailHeading.current?.focus();
  }, [openedRequest]);
  const openRequest = (versionId: string) => setOpenedRequest({ versionId });
  const [selections, setSelections] = useState<ExportSelection[]>([]);
  const [decisions, setDecisions] = useState<ReviewDecision[]>([]);
  // 작업 파일을 열 때마다 올려 상세의 입력 칸을 새로 만든다.
  const [loadCount, setLoadCount] = useState(0);
  const [confirmations, setConfirmations] = useState<ApprovalConfirmations>(EMPTY_CONFIRMATIONS);
  const [initialProgress] = useState(() => progressStore.load());
  const [completed, setCompleted] = useState(initialProgress.keys);
  const [progressError, setProgressError] = useState(initialProgress.ok ? '' : '저장된 처리 상태를 불러오지 못했습니다.');
  function updateProgress(key: string, checked: boolean) {
    const next = markApprovalItem(completed, key, checked);
    setCompleted(next);
    setProgressError(progressStore.save(next) ? '' : '처리 상태를 이 브라우저에 저장하지 못했습니다.');
  }
  const headingId = useId();
  const requests = useMemo(() => classifyReceivedMessages(entries.map(entry => entry.message), [], { titleFallback: 'none' })
    .flatMap((classified, index): Request[] => {
      if (classified.status !== 'new' && classified.status !== 'review' && classified.status !== 'resend') return [];
      return [{ ...entries[index], classified, versionId: JSON.stringify([classified.sourceId, classified.messageKey]) }];
    }), [entries]);

  function addPastedMessage() {
    setWorkspaceError('');
    setWorkspaceNotice('');
    const key = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID() : `pasted-${Date.now()}`;
    const created = createPastedMessageEntry(pasteBody, pasteTitle, new Date().toISOString(), key);
    if (!created.ok) { setWorkspaceError(created.message); return; }
    const preview = classifyReceivedMessages([created.entry.message], [], { titleFallback: 'none' })[0];
    if (preview.status === 'not-purchase') {
      setWorkspaceError("품의 메시지 형식이 아닙니다. '(품의)'로 시작하는 메시지를 붙여넣어 주세요.");
      return;
    }
    const versionId = JSON.stringify([created.entry.message.sourceId, created.entry.message.messageKey]);
    setEntries(previous => [...previous, created.entry]);
    setPasteTitle('');
    setPasteBody('');
    setOpenedRequest({ versionId });
    setWorkspaceNotice('품의 메시지를 목록에 추가했습니다.');
  }

  function saveWorkspaceFile() {
    setWorkspaceError('');
    if (entries.length === 0) {
      setWorkspaceError('저장할 접수 목록이 없습니다. 먼저 메시지를 붙여넣거나 파일을 열어 주세요.');
      return;
    }
    const filename = workspaceFilename(new Date());
    const json = serializeApprovalWorkspace({
      savedAt: new Date().toISOString(),
      messages: entries,
      selections,
      decisions,
      completedKeys: [...completed],
      confirmations,
    });
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json;charset=utf-8' }));
    const link = document.createElement('a');
    try {
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      setWorkspaceNotice(`${filename} 저장을 요청했습니다. 휴대용 저장장치로 옮긴 뒤 공용 PC의 다운로드 폴더 사본을 정리해 주세요.`);
    } finally {
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    }
  }

  async function loadWorkspaceFile(file: File | null) {
    if (!file) return;
    setWorkspaceError('');
    setWorkspaceNotice('');
    try {
      const text = await file.text();
      const parsed = parseApprovalWorkspace(text);
      if (!parsed.ok) { setWorkspaceError(parsed.message); return; }
      if (entries.length > 0 && !window.confirm('현재 접수 목록과 선택을 불러온 작업 파일 내용으로 바꿀까요?')) return;
      setEntries([...parsed.workspace.messages]);
      setSelections([...parsed.workspace.selections]);
      setDecisions([...parsed.workspace.decisions]);
      setConfirmations(parsed.workspace.confirmations ?? EMPTY_CONFIRMATIONS);
      setLoadCount(count => count + 1);
      const nextCompleted = new Set(parsed.workspace.completedKeys);
      setCompleted(nextCompleted);
      setProgressError(progressStore.save(nextCompleted) ? '' : '불러온 처리 상태를 이 브라우저에 저장하지 못했습니다.');
      const firstVersionId = firstWorkspaceVersionId(parsed.workspace.messages);
      if (firstVersionId) setOpenedRequest({ versionId: firstVersionId });
      else { setOpenedRequest(null); openFileButtonRef.current?.focus(); }
      setWorkspaceNotice(`작업 파일에서 ${parsed.workspace.messages.length}건의 메시지를 불러왔습니다.`);
    } catch {
      setWorkspaceError('작업 파일을 읽지 못했습니다. 파일을 다시 확인해 주세요.');
    }
  }

  function loadDemoMessages() {
    if (!demoMessages?.length) return;
    setWorkspaceError('');
    if (entries.length > 0 && !window.confirm('현재 목록을 합성 예시 메시지로 바꿀까요?')) return;
    setEntries([...demoMessages]);
    setSelections([]);
    setDecisions([]);
    setConfirmations(EMPTY_CONFIRMATIONS);
    setOpenedRequest(null);
    setWorkspaceNotice('합성 예시 메시지를 불러왔습니다. 실제 업무 전에는 기록을 비워 주세요.');
  }

  function clearBrowserRecords() {
    if (!window.confirm('이 브라우저에 저장된 품의 관리 처리 기록과 현재 화면의 접수 목록·선택을 모두 비울까요?\n(구매 요청 탭의 초안은 유지됩니다.)')) return;
    const cleared = progressStore.clear();
    setEntries([]);
    setSelections([]);
    setDecisions([]);
    setConfirmations(EMPTY_CONFIRMATIONS);
    setCompleted(new Set());
    setOpenedRequest(null);
    setPasteTitle('');
    setPasteBody('');
    setWorkspaceError('');
    setProgressError(cleared ? '' : '브라우저 저장소 비우기에 실패했습니다. 브라우저 설정에서 사이트 데이터를 정리해 주세요.');
    setWorkspaceNotice('이 브라우저의 품의 관리 처리 기록과 현재 화면 목록을 비웠습니다. 구매 요청 초안은 유지됩니다.');
  }
  const active = requests.find(request => request.versionId === openedRequest?.versionId) ?? requests[0];
  const selected = requests.flatMap(request => {
    const numbers = selections.find(selection => selection.versionId === request.versionId)?.itemNumbers;
    const available = parsedMessage(request)?.budgets.flatMap(budget => budget.items.map(item => item.number)) ?? [];
    const itemNumbers = numbers?.filter(number => available.includes(number)) ?? [];
    return itemNumbers.length ? [{ request, itemNumbers }] : [];
  });
  const versions = requests.flatMap(request => {
    const version = toReviewableVersion(request.classified, request.versionId, request.receivedAt);
    return version ? [version.message ? { ...version, message: applyConfirmations(version.message, version.versionId, confirmations) } : version] : [];
  });
  const review = evaluateExportSelection(versions, selected.map(({ request, itemNumbers }) => ({ versionId: request.versionId, itemNumbers })), decisions);
  const issueSources = selected.map(({ request }) => ({
    versionId: request.versionId, requestId: request.classified.requestId,
    receivedAt: receivedTime(request), title: requestTitle(request),
  }));

  return <main className="am-page" aria-labelledby={headingId}>
    <header className="am-head">
      <h1 id={headingId}>수신 품의 관리</h1>
      <div className="am-workspace-tools" role="group" aria-label="작업 파일과 브라우저 기록 관리">
        <input ref={fileInputRef} type="file" accept=".json,application/json" className="am-sr-only" tabIndex={-1} aria-hidden="true"
          onChange={event => {
            const file = event.currentTarget.files?.[0] ?? null;
            event.currentTarget.value = '';
            void loadWorkspaceFile(file);
          }} />
        <button ref={openFileButtonRef} type="button" className="am-btn" onClick={() => fileInputRef.current?.click()}>작업 파일 열기</button>
        <button type="button" className="am-btn" onClick={saveWorkspaceFile}>작업 파일 저장</button>
        {demoMessages && demoMessages.length > 0 && <button type="button" className="am-btn" onClick={loadDemoMessages}>합성 예시 불러오기</button>}
        <button type="button" className="am-btn am-btn--danger" onClick={clearBrowserRecords}>이 브라우저 기록 비우기</button>
      </div>
    </header>
    {workspaceError && <p className="am-banner am-banner--err" role="alert">{workspaceError}</p>}
    {workspaceNotice && <p className="am-banner am-banner--info" role="status">{workspaceNotice}</p>}
    <section className="am-panel am-intake" aria-label="쿨메신저 메시지 붙여넣기">
      <h2>쿨메신저 메시지 붙여넣기</h2>
      <p className="am-sub">쿨메신저로 받은 품의 메시지를 복사해 붙여넣어 접수합니다. 작업 파일(.json)로 저장해 행정실 PC로 옮겨 이어서 진행할 수 있습니다.</p>
      <div className="am-intake__fields">
        <label htmlFor={pasteTitleId}>제목 (선택 · 비워 두면 첫 줄 사용)</label>
        <input id={pasteTitleId} type="text" value={pasteTitle} onChange={event => setPasteTitle(event.target.value)} placeholder="예: (품의) 3학년 수업 준비물 구입" />
        <label htmlFor={pasteBodyId}>품의 메시지 본문</label>
        <textarea id={pasteBodyId} rows={4} value={pasteBody} onChange={event => setPasteBody(event.target.value)} placeholder="쿨메신저에서 복사한 '(품의)' 메시지를 여기에 붙여넣어 주세요." />
      </div>
      <div className="am-intake__actions">
        <button type="button" className="am-btn am-btn--primary" onClick={addPastedMessage}>목록에 추가</button>
      </div>
    </section>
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
      {active && <RequestDetail key={`${loadCount}-${active.versionId}`} request={active}
        headingRef={detailHeading}
        completed={completed}
        onProgress={updateProgress}
        confirmations={confirmations}
        onConfirmations={setConfirmations}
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
      <EdufineActions review={review} versions={versions} />
      <details className="am-export-more"><summary>기타 내보내기 (표 복사 · 일반 Excel)</summary>
        <ApprovalExportActions review={review} versions={versions} />
      </details>
    </section>
  </main>;
}
