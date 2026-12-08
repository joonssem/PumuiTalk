import React, { useEffect, useRef } from 'react';
import { SEND_GUIDE } from './send-guide.ts';
import type { CopyState } from './send-guide.ts';

/** 복사 버튼 아래의 결과와 다음 할 일. 알림 영역은 비어 있어도 두어 보조기기가 변화를 읽게 한다. */
export function CopyResult({ copy, message }: { copy: CopyState; message: string }) {
  const shown = copy !== null && message !== '' && copy.text === message ? copy : null;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (shown) box.current?.scrollIntoView({ block: 'nearest' }); }, [shown]);
  return <div ref={box} role="status" className="copy-result" data-state={shown ? shown.ok ? 'copied' : 'failed' : undefined}>
    {shown && <>
      <strong>{shown.ok ? '✓ 복사했어요' : '▲ 복사하지 못했어요. 아래 메시지를 직접 선택해 복사해 주세요.'}</strong>
      <p>{SEND_GUIDE}</p>
    </>}
  </div>;
}
