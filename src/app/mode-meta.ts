export type AppMode = 'purchase' | 'approval';

export function modeTitle(mode: AppMode): string {
  return mode === 'purchase' ? '품의톡 | 구매 요청' : '품의톡 | 품의 관리';
}

export function modeChangeNotice(mode: AppMode): string {
  return mode === 'purchase' ? '구매 요청 화면으로 전환했습니다.' : '품의 관리 화면으로 전환했습니다.';
}
