import { InjectionKey, Ref, watch } from 'vue'

export const kCompact: InjectionKey<Ref<boolean>> = Symbol('Compact')

export function useCompactScroll(compact: Ref<boolean>, transitioning?: Ref<boolean>) {
  let container: HTMLElement | undefined
  if (transitioning) {
    watch(transitioning, active => {
      if (!active && container) update(container)
    })
  }
  const onScroll = (e: Event) => {
    container = e.currentTarget as HTMLElement
    update(container)
  }
  function update(elem: HTMLElement) {
    // Avoid flipping the compact state while a transition is running,
    // which can leave the header stuck in an intermediate position.
    if (transitioning?.value) return
    const value = elem.scrollTop
    // Hysteresis: keep the current state inside the band so a couple of
    // wheel ticks cannot bounce the header between expanded and compact.
    if (value > 150) {
      compact.value = true
    } else if (value < 100) {
      compact.value = false
    }
  }
  return onScroll
}
