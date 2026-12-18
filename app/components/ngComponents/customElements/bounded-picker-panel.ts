/** Keep inline pickers inside the scrollable modal body, including its footer boundary. */
export function bindPickerPanel(menu: HTMLElement): () => void {
  const dropdown = menu.closest<HTMLElement>('.dropdown');
  const trigger = dropdown?.querySelector<HTMLElement>('button');
  const boundary = menu.closest<HTMLElement>('.modal-body');
  if (!dropdown || !trigger) return () => undefined;
  let frame = 0;
  const layout = () => {
    frame = 0;
    if (!menu.getClientRects().length) return;
    const b = trigger.getBoundingClientRect();
    const box = boundary?.getBoundingClientRect();
    const top = Math.max(0, box?.top ?? 0);
    const bottom = Math.min(window.innerHeight, box?.bottom ?? window.innerHeight);
    const above = Math.max(0, b.top - top - 2);
    const below = Math.max(0, bottom - b.bottom - 2);
    // Measure the unconstrained CSS height synchronously before applying the bound.
    menu.style.maxHeight = '';
    const naturalHeight = menu.getBoundingClientRect().height;
    const up = naturalHeight > below && above > below;
    menu.style.maxHeight = `${Math.floor(up ? above : below)}px`;
    menu.style.top = up ? 'auto' : '100%';
    menu.style.bottom = up ? '100%' : 'auto';
    menu.style.marginTop = up ? '0' : '2px';
    menu.style.marginBottom = up ? '2px' : '0';
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(layout);
  };
  const onScroll = (event: Event) => {
    if (!(event.target instanceof Node) || !menu.contains(event.target)) schedule();
  };
  dropdown.addEventListener('shown.bs.dropdown', schedule);
  window.addEventListener('resize', schedule);
  window.addEventListener('scroll', onScroll, true);
  const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(schedule);
  observer?.observe(trigger);
  if (boundary) observer?.observe(boundary);
  schedule();
  return () => {
    cancelAnimationFrame(frame);
    observer?.disconnect();
    dropdown.removeEventListener('shown.bs.dropdown', schedule);
    window.removeEventListener('resize', schedule);
    window.removeEventListener('scroll', onScroll, true);
  };
}
