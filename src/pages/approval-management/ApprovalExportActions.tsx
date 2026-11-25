import React, { useId, useRef, useState } from 'react';
import type { ExportReview, ReviewableVersion } from '../../domain/approval/review.ts';
import { APPROVAL_SHEET_NAMES, buildApprovalExportWorkbook } from '../../export/approval-data.ts';
import { approvalExportFilename } from '../../export/approval-filename.ts';
import { workbookSheetToTsv } from '../../export/approval-tsv.ts';

export function ApprovalExportActions({ review, versions }: {
  review: ExportReview;
  versions: readonly ReviewableVersion[];
}) {
  const [notice, setNotice] = useState('');
  const [showTsv, setShowTsv] = useState(false);
  const [building, setBuilding] = useState(false);
  const busy = useRef(false);
  const reasonsId = useId();
  const prepared = buildApprovalExportWorkbook(review, versions);
  const reason = !prepared.ok ? review.blockers[0]?.detail ?? prepared.message : null;
  const tsv = prepared.ok && showTsv ? workbookSheetToTsv(prepared.workbook, APPROVAL_SHEET_NAMES[0]) : '';

  async function copyTable() {
    if (!prepared.ok) { setNotice(reason ?? prepared.message); return; }
    try {
      const text = workbookSheetToTsv(prepared.workbook, APPROVAL_SHEET_NAMES[0]);
      await navigator.clipboard.writeText(text);
      setShowTsv(false);
      setNotice(`${review.lines.length}개 품목을 복사했습니다. Excel이나 한글에 붙여넣으세요.`);
    } catch {
      setShowTsv(true);
      setNotice('브라우저에서 복사하지 못했습니다. 아래 표를 직접 선택해 복사하거나 Excel 파일로 저장해 주세요.');
    }
  }

  async function downloadWorkbook() {
    if (!prepared.ok) { setNotice(reason ?? prepared.message); return; }
    if (busy.current) return;
    const filename = approvalExportFilename(new Date());
    busy.current = true;
    setBuilding(true);
    try {
      const { buildApprovalXlsx } = await import('../../export/approval-xlsx.ts');
      const bytes = await buildApprovalXlsx(prepared.workbook);
      const buffer = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(buffer).set(bytes);
      const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const link = document.createElement('a');
      try {
        link.href = url;
        link.download = filename;
        document.body.append(link);
        link.click();
        setNotice(`${filename} 다운로드를 요청했습니다. 브라우저 다운로드 목록에서 확인해 주세요.`);
      } finally {
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      }
    } catch {
      setNotice('Excel 파일을 만들지 못했습니다. 다시 시도하거나 TSV 복사를 이용해 주세요. 선택한 내용은 유지됩니다.');
    } finally {
      busy.current = false;
      setBuilding(false);
    }
  }

  return <div className="am-export-actions">
    {reason && <p id={reasonsId}>{reason}</p>}
    <div className="am-export-buttons">
      <button type="button" className="am-btn am-btn--primary" aria-disabled={!prepared.ok} aria-describedby={reason ? reasonsId : undefined} onClick={copyTable}>표(TSV) 복사</button>
      <button type="button" className="am-btn" aria-disabled={!prepared.ok || building} aria-describedby={reason ? reasonsId : undefined} onClick={downloadWorkbook}>{building ? 'Excel 파일 만드는 중' : 'Excel 파일 저장'}</button>
    </div>
    {notice && <p role="status">{notice}</p>}
    {tsv && <label className="am-export-preview">복사용 표<textarea readOnly value={tsv} onFocus={event => event.currentTarget.select()} /></label>}
  </div>;
}
