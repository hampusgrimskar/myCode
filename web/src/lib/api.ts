// Access to the local backend. The server requires a token on /api/* and /ws
// (see server/src/index.ts). It is handed to the UI once as `#token=...` in the URL.

const STORAGE_KEY = "my-code.token"

function readToken(): string | null {
  const fromHash = new URLSearchParams(location.hash.slice(1)).get("token")
  if (fromHash) {
    localStorage.setItem(STORAGE_KEY, fromHash)
    // Remove it from the address bar so it is not copied, bookmarked or screenshotted.
    history.replaceState(null, "", location.pathname + location.search)
    return fromHash
  }
  return localStorage.getItem(STORAGE_KEY)
}

export const token = readToken()

// Pasting a new link into an open tab only changes the fragment, which does not reload the page.
// Reload so readToken() picks up the new token and every connection uses it.
window.addEventListener("hashchange", () => {
  if (new URLSearchParams(location.hash.slice(1)).has("token")) location.reload()
})

/** fetch() for /api/* with the token attached. */
export function apiFetch(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers)
  if (token) headers.set("Authorization", `Bearer ${token}`)
  return fetch(path, { ...init, headers })
}

/** WebSocket URL on the same origin; browsers cannot set headers, so the token goes in the query. */
export function wsUrl(path: string) {
  const protocol = location.protocol === "https:" ? "wss:" : "ws:"
  const url = new URL(path, `${protocol}//${location.host}`)
  if (token) url.searchParams.set("token", token)
  return url.toString()
}
