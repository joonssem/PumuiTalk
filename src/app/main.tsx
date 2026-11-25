import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ApprovalManagement } from '../pages/approval-management/ApprovalManagement.tsx';
import { PurchaseRequest } from '../pages/purchase-request/PurchaseRequest.tsx';
import { makeApprovalDemo } from './approval-demo.ts';
import './styles.css';

function App() {
  const [mode, setMode] = useState<'purchase' | 'approval'>('purchase');
  const [demoMessages] = useState(makeApprovalDemo);
  return <>
    <nav className="app-mode-bar" aria-label="업무 모드">
      <button type="button" aria-pressed={mode === 'purchase'} onClick={() => setMode('purchase')}>구매 요청</button>
      <button type="button" aria-pressed={mode === 'approval'} onClick={() => setMode('approval')}>품의 관리</button>
    </nav>
    <div hidden={mode !== 'purchase'}><PurchaseRequest /></div>
    <div hidden={mode !== 'approval'}>
      <p className="app-demo-note">합성 수신 메시지로 품의 관리 기능을 확인할 수 있습니다.</p>
      <ApprovalManagement messages={demoMessages} />
    </div>
  </>;
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
