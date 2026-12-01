export function getViewerKey(scope: "article" | "profile", id: string) {
  const storageKey = `uhj-view:${scope}:${id}`;
  try {
    const stored = window.sessionStorage.getItem(storageKey);
    if (stored) return stored;
    const key = window.crypto.randomUUID();
    window.sessionStorage.setItem(storageKey, key);
    return key;
  } catch {
    return window.crypto.randomUUID();
  }
}
