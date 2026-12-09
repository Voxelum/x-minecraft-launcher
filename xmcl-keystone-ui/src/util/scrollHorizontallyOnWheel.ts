export function scrollHorizontallyOnWheel(
  element: Pick<HTMLElement, 'scrollLeft' | 'scrollWidth' | 'clientWidth' | 'scrollBy'>,
  event: Pick<WheelEvent, 'ctrlKey' | 'shiftKey' | 'deltaX' | 'deltaY' | 'deltaMode' | 'preventDefault'>,
) {
  if (event.ctrlKey || event.shiftKey || !event.deltaY || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return

  const maxScroll = element.scrollWidth - element.clientWidth
  if (maxScroll <= 0 || (event.deltaY < 0 ? element.scrollLeft <= 0 : element.scrollLeft >= maxScroll - 1)) return

  const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientWidth : 1
  event.preventDefault()
  element.scrollBy({ left: event.deltaY * scale, behavior: 'instant' })
}
