// Small saved settings. Strict privacy modes block localStorage; then they last until the page closes.

const memory = new Map();

export const store = {
  get(key) {
    if (memory.has(key)) return memory.get(key);
    try { return localStorage.getItem(key); } catch { return null; }
  },
  set(key, value) {
    try { localStorage.setItem(key, value); } catch { memory.set(key, value); }
  },
};
