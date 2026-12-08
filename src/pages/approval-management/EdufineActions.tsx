import React, { useId, useRef, useState } from 'react';
import type { ExportReview, ReviewableVersion } from '../../domain/approval/review.ts';
import { edufineItemsFilename } from '../../export/approval-filename.ts';
import { buildDraftText } from '../../export/draft-text.ts';
import { buildEdufineItems } from '../../export/edufine-items.ts';

/** 에듀파인 입력용: 품목내역 양식 Excel 저장과 기안문 본문 복사. 확인된 금액만 쓰므로 하나라도 확인 전이면 막는다. */
export function EdufineActions({ review, versions }: {
  review: ExportReview;
  versions: readonly ReviewableVersion[];
}) {
  const [notice, setNotice] = useState('');
  const [showDraft, setShowDraft] = useState(false);
  const [building, setBuilding] = useState(false);
  const busy = useRef(false);
  const reasonsId = useId();
  const prepared = buildEdufineItems(review, versions);
  const blocked = prepared.ok ? null : prepared;
  // 공통 차단 사유의 전체 목록은 위 '내보내기 전 확인 사항'에 있으므로 여기서는 첫 사유만 보여 준다.
  const details = blocked && blocked.code !== 'export-blocked' ? blocked.details : [];
  const draft = prepared.ok ? buildDraftText(prepared) : '';

  async function copyDraft() {
    if (!prepared.ok) { setNotice(prepared.message); return; }
    try {
      await navigator.clipboard.writeText(draft);
      setShowDraft(false);
      setNotice('기안문 본문을 복사했습니다. 에듀파인 기안문에 붙여넣고 학교 서식에 맞게 다듬어 주세요.');
    } catch {
      setShowDraft(true);
      setNotice('브라우저에서 복사하지 못했습니다. 아래 본문을 직접 선택해 복사해 주세요.');
    }
  }

  async function downloadItems() {
    if (!prepared.ok) { setNotice(prepared.message); return; }
    if (busy.current) return;
    const filename = edufineItemsFilename(new Date());
    busy.current = true;
    setBuilding(true);
    try {
      const { buildEdufineXlsx } = await import('../../export/edufine-xlsx.ts');
      const bytes = await buildEdufineXlsx(prepared.rows);
      const buffer = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(buffer).set(bytes);
      const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const link = document.createElement('a');
      try {
        link.href = url;
        link.download = filename;
        document.body.append(link);
        link.click();
        setNotice(`${filename} 다운로드를 요청했습니다. 품목 ${prepared.itemCount}개, 합계 ${prepared.total.toLocaleString('ko-KR')}원입니다.`);
      } finally {
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      }
    } catch {
      setNotice('품목내역 파일을 만들지 못했습니다. 다시 시도해 주세요. 선택한 내용은 유지됩니다.');
    } finally {
      busy.current = false;
      setBuilding(false);
    }
  }

  return <section className="am-export-actions am-edufine" aria-label="에듀파인 입력용">
    <h3>에듀파인 입력용</h3>
    {blocked && <div id={reasonsId}>
      <p>{blocked.message}</p>
      {details.length > 0 && <ul aria-label="에듀파인 양식 확인 사항">{details.map(detail => <li key={detail}>{detail}</li>)}</ul>}
    </div>}
    <div className="am-export-buttons">
      <button type="button" className="am-btn am-btn--primary" aria-disabled={!prepared.ok || building} aria-describedby={blocked ? reasonsId : undefined} onClick={downloadItems}>{building ? '품목내역 파일 만드는 중' : '에듀파인 품목내역 Excel 저장'}</button>
      <button type="button" className="am-btn am-btn--primary" aria-disabled={!prepared.ok} aria-describedby={blocked ? reasonsId : undefined} onClick={copyDraft}>기안문 본문 복사</button>
    </div>
    {notice && <p role="status">{notice}</p>}
    {showDraft && draft && <label className="am-export-preview">기안문 본문<textarea readOnly value={draft} onFocus={event => event.currentTarget.select()} /></label>}
  </section>;
}
