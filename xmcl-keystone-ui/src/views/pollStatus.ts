export function pollStatus(refresh: () => Promise<void>, ready: () => boolean, done: () => void) {
  let active = true
  let pending = false
  async function tick() {
    if (pending) return
    pending = true
    await refresh()
    pending = false
    if (active && ready()) stop()
  }
  function stop() {
    if (!active) return
    active = false
    clearInterval(timer)
    clearTimeout(deadline)
    done()
  }
  const timer = setInterval(() => void tick(), 400)
  const deadline = setTimeout(stop, 8000)
  void tick()
  return stop
}
