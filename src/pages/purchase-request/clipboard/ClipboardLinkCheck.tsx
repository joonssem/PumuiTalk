import { useId, useRef, useState } from 'react';
import { inspectPaste } from '../../../clipboard/inspect.ts';
import type { ClipboardInspection } from '../../../clipboard/inspect.ts';
import { shopNames, allShops } from '../model.ts';
import './clipboard.css';

export function ClipboardLinkCheck() {
  const id = useId();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [result, setResult] = useState<ClipboardInspection | null>(null);
  return <details className="clipboard-check" onToggle={event => { if (!event.currentTarget.open) setResult(null); }}>
    <summary>상품 링크 복사 확인</summary>
    <p id={id + '-help'}>쇼핑몰 장바구니에서 평소처럼 복사한 뒤 아래에 붙여넣으세요. 일반 붙여넣기(Ctrl+V)를 사용해 주세요. 원문과 링크는 저장·전송하지 않고 개수만 표시합니다. 구매 목록에는 담지 않습니다.</p>
    <label htmlFor={id}>링크 확인용 붙여넣기</label>
    <textarea id={id} ref={inputRef} rows={2} value="" onChange={() => {}} aria-describedby={id + '-help'}
      placeholder="여기에 장바구니를 붙여넣어 확인하세요" onPaste={event => {
        event.preventDefault(); setResult(inspectPaste(event.clipboardData));
      }} />
    <div role="status" aria-live="polite">
      {result?.status === 'too-large' && <p>복사한 내용이 너무 큽니다. 장바구니 일부만 복사해 다시 확인해 주세요.</p>}
      {result?.status === 'unavailable' && <p>붙여넣기 정보를 읽지 못했습니다. 장바구니를 다시 복사해 주세요.</p>}
      {result?.status === 'inspected' && <>
        <p>서식 포함: {result.hasHtml ? '있음' : '없음'} · 일반 글자: {result.hasPlainText ? '있음' : '없음'}</p>
        <p>일반 글자의 주소 {result.plainLinkCount}개 · 서식의 링크 {result.htmlLinkCount}개</p>
        <ul>{allShops.map(shop => <li key={shop}>{shopNames[shop]}: 링크 {result.shops[shop].links}개 · 상품 후보 {result.shops[shop].products}개{shop === 'coupang' ? ' (분석 준비 중 · 링크 수만 확인)' : ''}</li>)}</ul>
        <p>상품 후보는 알려진 주소 형식만 센 값이며 품목 연결 결과가 아닙니다. 아이스크림몰·이마트몰·교보문고·쿠팡은 상품 주소 형식 확인 전이라 링크 수만 참고해 주세요.</p>
        {!result.hasHtml && <p>이번 복사에는 서식이 없습니다. 이 결과만으로 해당 쇼핑몰에서 링크를 복사할 수 없다고 단정할 수는 없습니다.</p>}
      </>}
    </div>
    {result && <button type="button" onClick={() => { setResult(null); inputRef.current?.focus(); }}>확인 결과 지우기</button>}
  </details>;
}
