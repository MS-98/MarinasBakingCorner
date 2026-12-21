// Safe wrappers around browser storage (some private-browsing modes throw).

export const keys = {
  voted: (eventId: string) => `mbc.voted.${eventId}`,
  draft: (eventId: string) => `mbc.draft.${eventId}`,
  justVoted: 'mbc.justVoted',
  mockVotes: (eventId: string) => `mbc.mockVotes.${eventId}`,
};

function area(kind: 'local' | 'session'): Storage | null {
  try {
    return kind === 'local' ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

export function getItem(key: string, kind: 'local' | 'session' = 'local'): string | null {
  try {
    return area(kind)?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function setItem(key: string, value: string, kind: 'local' | 'session' = 'local'): void {
  try {
    area(kind)?.setItem(key, value);
  } catch {
    /* storage full or blocked: the site still works, it just won't remember */
  }
}

export function removeItem(key: string, kind: 'local' | 'session' = 'local'): void {
  try {
    area(kind)?.removeItem(key);
  } catch {
    /* ignore */
  }
}

export function getJSON<T>(key: string, kind: 'local' | 'session' = 'local'): T | null {
  const raw = getItem(key, kind);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function hasVoted(eventId: string): boolean {
  return getItem(keys.voted(eventId)) !== null;
}
