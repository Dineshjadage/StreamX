// Notify other tabs without putting account or video identifiers in shared storage.
export const accountEvent = 'streamx:account-change';
export function accountChanged() {
  try {
    localStorage.removeItem('streamx:saved');
    localStorage.setItem(accountEvent, String(Date.now()));
  } catch { /* Storage can be disabled. The catalog also refreshes on focus. */ }
}
