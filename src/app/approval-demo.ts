import type { RequestDepartment } from '../domain/purchase/request-department.ts';
import type { ReceivedMessage } from '../domain/approval/index.ts';
import { buildPurchaseMessage } from '../messenger/index.ts';
import { createManualItem } from '../pages/purchase-request/model.ts';

export function makeApprovalDemo(): { message: ReceivedMessage; receivedAt: string | null }[] {
  function body(requestId: string, purpose: string, quantity: number, requestDepartment?: RequestDepartment) {
    const item = {
      ...createManualItem('gmarket', '합성 필기구 세트'),
      quantity,
      discountedUnitPrice: 3000,
      calculatedAmount: quantity * 3000,
      budgetId: 'demo-education',
      budgetName: '합성 교육활동비',
      priceVerified: true,
    };
    const result = buildPurchaseMessage({ requestId, purpose, requestDepartment, items: [item], shippingGroups: [] });
    if (!result.ok) throw new Error(result.message);
    return result.text;
  }

  const first = body('DEMO-APPROVAL-01', '합성 수업 준비물', 2, 'grade-2');
  const newer = body('DEMO-APPROVAL-01', '합성 수업 준비물', 3, 'grade-2');
  const separate = body('DEMO-APPROVAL-02', '합성 활동 물품', 1);
  return [
    { message: { sourceId: 'demo', messageKey: '1', title: '(품의) 합성 수업 준비물', body: first }, receivedAt: '2026-01-15T09:00:00+09:00' },
    { message: { sourceId: 'demo', messageKey: '2', title: '(품의) 합성 활동 물품', body: separate }, receivedAt: null },
    { message: { sourceId: 'demo', messageKey: '3', title: '(품의) 합성 수업 준비물', body: newer }, receivedAt: '2026-01-15T09:30:00+09:00' },
    { message: { sourceId: 'demo', messageKey: '4', title: '(품의) 내용 검토 예시', body: '(품의) 내용 검토 예시\n합성 물품 요청 내용을 확인해 주세요.' }, receivedAt: '2026-01-15T10:00:00+09:00' },
  ];
}
