export type SplitInput = { budgetName: string; quantity: string };
export type SplitValidation = { valid: boolean; total: number | null; errors: string[] };

export function compareConfirmedAmounts(original: number | null, amounts: readonly (number | null)[]) {
  const sum = amounts.every(amount => amount !== null)
    ? amounts.reduce<number>((total, amount) => total + (amount ?? 0), 0)
    : null;
  if (sum === null) return { total: null, error: '각 행의 확인한 상품금액을 0 이상의 정수로 입력해 주세요.' };
  if (!Number.isSafeInteger(sum)) return { total: null, error: '배정 금액 합계가 허용 범위를 초과했습니다.' };
  return { total: sum, error: original !== null && sum !== original ? '배정 금액 합계가 원본 상품금액과 다릅니다.' : null };
}

export function validateSplit(original: number | null, rows: readonly SplitInput[]): SplitValidation {
  const errors: string[] = [];
  if (original === null || !Number.isSafeInteger(original) || original <= 0) errors.push('원래 수량을 먼저 확인해 주세요.');
  if (!rows.length) errors.push('분할할 예산을 추가해 주세요.');
  if (rows.some(row => !row.budgetName.trim())) errors.push('각 행의 예산명을 입력해 주세요.');
  const values = rows.map(row => /^\d+$/.test(row.quantity) ? Number(row.quantity) : NaN);
  const validValues = values.every(n => Number.isSafeInteger(n) && n > 0);
  if (!validValues) errors.push('각 수량은 1 이상의 안전한 정수로 입력해 주세요.');
  const sum = validValues ? values.reduce((a, b) => a + b, 0) : null;
  const total = sum !== null && Number.isSafeInteger(sum) ? sum : null;
  if (validValues && total === null) errors.push('수량 합계가 허용 범위를 초과했습니다.');
  if (total !== null && original !== null && total !== original) errors.push(`분할 수량 합계 ${total}개가 원래 수량 ${original}개와 다릅니다.`);
  return { valid: errors.length === 0, total, errors };
}
