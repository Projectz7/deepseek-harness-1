/** Add-on-only preference, stored separately from native settings. */
const KEY = 'dsh.jarvis.showProgress'

/** Whether the floating panel shows the Fábrica IA cycle line. */
export function showProgress(): boolean {
  try {
    return window.localStorage.getItem(KEY) !== 'off'
  } catch {
    return true
  }
}

/** Persist the preference; invalid storage keeps the default. */
export function setShowProgress(value: boolean): void {
  try {
    window.localStorage.setItem(KEY, value ? 'on' : 'off')
  } catch {
    // Private browsing or disabled storage: the in-memory toggle still applies.
  }
}
