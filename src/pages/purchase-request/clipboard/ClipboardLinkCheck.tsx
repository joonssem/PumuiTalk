import type { ClipboardInspection } from '../../../clipboard/inspect.ts';
import { shopNames, allShops } from '../model.ts';
import './clipboard.css';

export function ClipboardInspectionResult({ result, count }: { result: ClipboardInspection | null; count: number }) {
  if (!result) return null;
  if (result.status !== 'inspected') {
    return <p>마지막 붙여넣기 기준 · 확인 {count}회 · {result.status === 'too-large'
      ? '복사한 내용이 너무 큽니다. 장바구니 일부만 복사해 다시 확인해 주세요.'
      : '붙여넣기 정보를 읽지 못했습니다. 장바구니를 다시 복사해 주세요.'}</p>;
  }
  const emptyPaste = !result.hasHtml && !result.hasPlainText;
  const supportedLinkTotal = allShops.reduce((sum, shop) => sum + result.shops[shop].links, 0);
  const supportedProductTotal = allShops.reduce((sum, shop) => sum + result.shops[shop].products, 0);
  return <>
    <p>마지막 붙여넣기 기준 · 확인 {count}회 · 서식 포함: {result.hasHtml ? '있음' : '없음'} · 일반 글자: {result.hasPlainText ? '있음' : '없음'}</p>
    {emptyPaste
      ? <p>복사된 글자와 서식이 모두 없습니다. 쇼핑몰 장바구니 화면에서 내용을 선택한 뒤 다시 복사해 주세요.</p>
      : <>
        <p>일반 글자의 주소 {result.plainLinkCount}개 · 서식의 링크 {result.htmlLinkCount}개</p>
        <ul>{allShops.map(shop => <li key={shop}>{shopNames[shop]}: 링크 {result.shops[shop].links}개 · 상품 후보 {result.shops[shop].products}개{shop === 'coupang' ? ' (분석 준비 중 · 링크 수만 확인)' : ''}</li>)}</ul>
        <p>상품 후보는 현재 등록된 일부 주소 형식만 센 참고값이며 품목 연결 결과가 아닙니다. G마켓·11번가·YES24도 주소 형식이 다르면 0개로 표시될 수 있고, 아이스크림몰·이마트몰·교보문고·쿠팡은 주소 형식 확인 전이라 링크 수만 참고해 주세요.</p>
        {result.hasHtml && supportedLinkTotal > 0 && supportedProductTotal === 0 && <p>쇼핑몰 링크는 복사되었지만 현재 진단 기준과 일치하는 상품 주소 형식은 찾지 못했습니다. 이 결과만으로 상품 링크가 없거나 복사가 실패했다고 단정할 수 없습니다. 쇼핑몰의 다른 상품 주소 형식·경유 링크이거나 판매처·메뉴 링크일 수 있습니다. 구매 목록 붙여넣기·분석은 이 결과와 관계없이 평소처럼 사용할 수 있습니다.</p>}
        {result.hasHtml && result.htmlLinkCount > 0 && supportedLinkTotal === 0 && <p>서식에 링크는 있지만 현재 지원·준비 대상 쇼핑몰 주소와 일치하는 링크가 없습니다.</p>}
        {!result.hasHtml && <p>이번 복사에는 서식이 없습니다. 이 결과만으로 해당 쇼핑몰에서 링크를 복사할 수 없다고 단정할 수는 없습니다.</p>}
      </>}
  </>;
}

/** 장바구니 붙여넣기 칸의 마지막 붙여넣기 진단 결과만 표시한다. 별도 입력칸은 두지 않으며, 품목 링크 연결은 분석 단계(item-links)에서 한다. */
export function ClipboardLinkCheck({ result, count, onClear }: {
  result: ClipboardInspection | null;
  count: number;
  onClear: () => void;
}) {
  return <details className="clipboard-check">
    <summary>상품 링크 복사 확인{result ? ` · 마지막 붙여넣기 확인 ${count}회` : ''}</summary>
    <p>위의 장바구니 붙여넣기 칸에 평소처럼 붙여넣기(Ctrl+V)하면 서식 링크 개수를 함께 확인합니다. 마지막 붙여넣기 기준의 개수만 표시합니다. 상품 링크는 '내용 분석하기' 때 상품명이 같은 품목에만 연결되어 품의 메시지에 담기며, 원문 서식은 저장·전송하지 않습니다.</p>
    <div role="status" aria-live="polite">
      {result
        ? <ClipboardInspectionResult result={result} count={count} />
        : <p>아직 붙여넣기 확인 결과가 없습니다. 위의 장바구니 입력란에 붙여넣으면 결과가 표시되며, 입력을 직접 수정하거나 비우면 이전 결과는 사라집니다.</p>}
    </div>
    {result && <button type="button" onClick={onClear}>확인 결과 지우기</button>}
  </details>;
}
