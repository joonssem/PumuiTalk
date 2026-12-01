import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ApprovalManagement } from '../pages/approval-management/ApprovalManagement.tsx';
import { PurchaseRequest } from '../pages/purchase-request/PurchaseRequest.tsx';
import { makeApprovalDemo } from './approval-demo.ts';
import { modeChangeNotice, modeTitle } from './mode-meta.ts';
import type { AppMode } from './mode-meta.ts';
import './styles.css';

function App() {
  const [mode, setMode] = useState<AppMode>('purchase');
  const [modeNotice, setModeNotice] = useState('');
  const [demoMessages] = useState(makeApprovalDemo);
  useEffect(() => {
    document.title = modeTitle(mode);
  }, [mode]);
  const switchMode = (next: AppMode) => {
    if (next === mode) return;
    setMode(next);
    setModeNotice(modeChangeNotice(next));
  };
  return <>
    <nav className="app-mode-bar" aria-label="업무 모드">
      <button type="button" aria-pressed={mode === 'purchase'} onClick={() => switchMode('purchase')}>구매 요청</button>
      <button type="button" aria-pressed={mode === 'approval'} onClick={() => switchMode('approval')}>품의 관리</button>
    </nav>
    <p className="sr-only" role="status" aria-live="polite">{modeNotice}</p>
    <div hidden={mode !== 'purchase'}><PurchaseRequest /></div>
    <div hidden={mode !== 'approval'}>
      <ApprovalManagement demoMessages={demoMessages} />
    </div>
  </>;
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
