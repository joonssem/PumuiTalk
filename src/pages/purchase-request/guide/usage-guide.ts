// 사용법 안내의 펼침 상태. 저장소를 쓸 수 없어도 안내는 펼쳐서 보여 준다.
export const USAGE_GUIDE_KEY = 'pumuitalk.usage-guide';

type GuideStorage = () => { getItem(key: string): string | null; setItem(key: string, value: string): void };

/** 처음 방문이면 펼치고, 이후에는 마지막 상태를 따른다. */
export function readGuideOpen(storage: GuideStorage): boolean {
  try {
    const value = storage().getItem(USAGE_GUIDE_KEY);
    return value !== 'closed';
  } catch {
    return true;
  }
}

export function saveGuideOpen(storage: GuideStorage, open: boolean): void {
  try {
    storage().setItem(USAGE_GUIDE_KEY, open ? 'open' : 'closed');
  } catch {
    // 상태를 기억하지 못해도 안내는 동작한다.
  }
}

/** 방문을 기록한다. 처음 방문에서 아무것도 누르지 않아도 다음에는 접어 둔다. */
export function markGuideSeen(storage: GuideStorage): void {
  try {
    if (storage().getItem(USAGE_GUIDE_KEY) === null) saveGuideOpen(storage, false);
  } catch {
    // 기록하지 못하면 다음에도 펼쳐서 보여 준다.
  }
}
