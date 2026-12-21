// Applies the chosen theme (src/app/layout/theme.ts) before the first paint. A
// file of its own, because the Content Security Policy blocks inline scripts.
try {
  const theme = localStorage.getItem('theme');
  if (theme === 'light' || theme === 'dark') {
    document.documentElement.dataset.theme = theme;
  }
} catch {
  // Storage is blocked: the theme of the system applies.
}
