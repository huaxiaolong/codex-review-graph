export function revealInPane(pane, target) {
  if (!target || !pane.clientWidth || !pane.clientHeight) return;
  const bounds = pane.getBoundingClientRect();
  const rect = target.getBoundingClientRect();
  const left = rect.left - bounds.left - pane.clientLeft;
  const top = rect.top - bounds.top - pane.clientTop;
  if (left < 0 || left + rect.width > pane.clientWidth) {
    pane.scrollLeft += left + (rect.width - pane.clientWidth) / 2;
  }
  if (top < 0 || top + rect.height > pane.clientHeight) {
    pane.scrollTop += top + (rect.height - pane.clientHeight) / 2;
  }
}
