/**
 * Moves what the UI kept in localStorage under the app's old name ("my-code.x", "my-code:x") to the
 * keys of its new name ("tango.x", "tango:x"). Runs once on import, before anything reads a key:
 * imported first in main.tsx. A key the new name already has is kept as it is.
 */
const OLD = /^my-code(?=[.:])/

for (const key of Object.keys(localStorage)) {
  if (!OLD.test(key)) continue
  const value = localStorage.getItem(key)
  const renamed = key.replace(OLD, "tango")
  if (value !== null && localStorage.getItem(renamed) === null) localStorage.setItem(renamed, value)
  localStorage.removeItem(key)
}
