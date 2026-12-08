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
    <p>금액과 배송비는 품의 담당자가 확인해요.</p>
    <ol>
      <li>쇼핑몰 장바구니에서 살 것만 체크하고 Ctrl+A, Ctrl+C로 복사하세요.</li>
      <li>품의톡에 Ctrl+V로 붙여넣으면 담겨요. 물품이 많으면 살 것만 골라 담으세요.</li>
      <li>다른 쇼핑몰도 같은 방법으로 이어서 붙여넣으세요.</li>
      <li>‘다 담았어요’를 누르고 메시지를 복사해 쿨메신저로 품의 담당자에게 보내세요.</li>
    </ol>
    <p>목록은 자동으로 저장하지 않아요. 이어서 하려면 ‘② 보내기’ 맨 아래의 ‘초안 저장’을 눌러 주세요.</p>
  </details>;
}
