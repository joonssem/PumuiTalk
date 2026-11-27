import React, { useEffect, useState } from 'react';
import { markGuideSeen, readGuideOpen, saveGuideOpen } from './usage-guide.ts';

const storage = () => window.localStorage;

export function UsageGuide() {
  const [open, setOpen] = useState(() => readGuideOpen(storage));
  useEffect(() => markGuideSeen(storage), []);
  // details의 toggle 이벤트는 처음 그릴 때도 발생하므로 summary를 누른 경우만 저장한다.
  const toggle = (event: React.MouseEvent) => {
    event.preventDefault();
    setOpen(!open);
    saveGuideOpen(storage, !open);
  };
  return <details className="panel usage-guide" open={open}>
    <summary onClick={toggle}>사용법 안내</summary>
    <p>금액과 배송비는 담는 분이 확인해 주세요. 장바구니에서 읽은 값을 함께 보여 드려요.</p>
    <ol>
      <li>쇼핑몰 장바구니에서 내 상품만 선택해 배송비를 확인한 뒤 복사하세요. 체크한 업체의 금액은 소계와 맞으면 확인 상태가 되고, 체크하지 않은 상품은 담은 뒤 하나씩 금액을 확인해야 해요. 필요한 상품을 체크하고 복사하면 확인이 줄어요.</li>
      <li>붙여넣고 내 품목만 담으세요. 분석 결과는 검색해서 고르고, 고칠 줄만 펼치세요. 담으면 입력란이 비워지니 다음 장바구니를 이어서 붙여넣으세요. 뺀 상품은 구매 목록의 ‘빼 둔 상품’에 남아요.</li>
      <li>예산을 입력한 뒤 금액과 배송비를 확인하세요. 상품 내용은 카드의 ‘상품 수정’에서 고쳐요.</li>
      <li>구매 목적을 쓰고 메시지를 복사해 쿨메신저로 품의 담당자에게 직접 보내세요.</li>
    </ol>
    <p>목록은 자동으로 저장하지 않아요. 이어서 하려면 ‘초안 저장’을 눌러 주세요.</p>
  </details>;
}
