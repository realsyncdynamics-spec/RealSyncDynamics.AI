// Vitest setup — wires @testing-library/jest-dom matchers (toBeInTheDocument,
// toHaveClass, etc.) into expect(). Imported automatically via the
// `setupFiles` entry in vitest.config.ts before each test file.
import '@testing-library/jest-dom/vitest';

// Node ≥ 25 bringt ein eigenes globales `localStorage`/`sessionStorage` mit.
// Ohne `--localstorage-file` fehlen diesem Objekt die Methoden
// (`localStorage.clear is not a function`), und weil der Name schon belegt
// ist, setzt vitest das jsdom-Storage nicht ein. Dann das echte Storage des
// jsdom-Fensters verwenden. Unter Node 22 (CI) ist die Prüfung ein No-op.
const dom = (globalThis as { jsdom?: { window: Window } }).jsdom;
for (const name of ['localStorage', 'sessionStorage'] as const) {
  let usable = false;
  try {
    usable = typeof globalThis[name]?.clear === 'function';
  } catch {
    usable = false;
  }
  if (!usable && dom) {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      enumerable: true,
      value: dom.window[name],
      writable: true,
    });
  }
}
