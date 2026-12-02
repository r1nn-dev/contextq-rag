// Applies the saved theme before the first paint so a reload does not flash the other theme
// (docs/ui/design.md §5). Loaded from <head> as a file because the CSP blocks inline scripts.
// The key and values must match src/hooks/useTheme.ts.
try {
  var saved = window.localStorage.getItem('contextq-theme')
  if (saved === 'light' || saved === 'dark') document.documentElement.dataset.theme = saved
} catch (e) {
  // storage unavailable: the CSS media query follows the OS setting
}
