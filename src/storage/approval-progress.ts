type ProgressStorage = Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'removeItem'>>;
const STORAGE_KEY = 'pumuitalk.approval-item-progress';

export function approvalItemProgressKey(versionId: string, checksum: string | null, itemNumber: number): string {
  return JSON.stringify([versionId, checksum, itemNumber]);
}

export function markApprovalItem(keys: ReadonlySet<string>, key: string, checked: boolean): Set<string> {
  const updated = new Set(keys);
  if (checked) updated.add(key);
  else updated.delete(key);
  return updated;
}

export function createApprovalProgressStore(getStorage: () => ProgressStorage) {
  return {
    load(): { ok: boolean; keys: Set<string> } {
      try {
        const raw = getStorage().getItem(STORAGE_KEY);
        if (raw === null) return { ok: true, keys: new Set() };
        const value = JSON.parse(raw);
        if (value?.version === 1 && Array.isArray(value.keys) && value.keys.every((key: unknown) => typeof key === 'string')) {
          return { ok: true, keys: new Set<string>(value.keys) };
        }
      } catch {
        return { ok: false, keys: new Set() };
      }
      return { ok: false, keys: new Set() };
    },
    save(keys: ReadonlySet<string>): boolean {
      try {
        getStorage().setItem(STORAGE_KEY, JSON.stringify({ version: 1, keys: [...keys] }));
        return true;
      } catch {
        return false;
      }
    },
    clear(): boolean {
      try {
        const storage = getStorage();
        if (typeof storage.removeItem === 'function') storage.removeItem(STORAGE_KEY);
        else storage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, keys: [] }));
        return true;
      } catch {
        return false;
      }
    },
  };
}
