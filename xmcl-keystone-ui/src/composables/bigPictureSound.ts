export type BigPictureSoundType = 'navigate' | 'confirm' | 'back' | 'tab' | 'launch' | 'favorite'

interface ToneStep {
  freq: number
  endFreq?: number
  duration: number
  delay?: number
  cutoff: number
  gain: number
}

const SOUND_PRESETS: Record<BigPictureSoundType, ToneStep[]> = {
  navigate: [{ freq: 210, endFreq: 165, duration: 0.038, cutoff: 650, gain: 0.1 }],
  confirm: [
    { freq: 329.63, endFreq: 340, duration: 0.065, cutoff: 900, gain: 0.11 },
    { freq: 440, duration: 0.1, delay: 0.045, cutoff: 1050, gain: 0.1 },
  ],
  back: [{ freq: 245, endFreq: 175, duration: 0.075, cutoff: 700, gain: 0.1 }],
  tab: [{ freq: 280, endFreq: 330, duration: 0.05, cutoff: 820, gain: 0.095 }],
  favorite: [
    { freq: 392, duration: 0.06, cutoff: 950, gain: 0.1 },
    { freq: 523.25, duration: 0.11, delay: 0.05, cutoff: 1100, gain: 0.11 },
  ],
  launch: [
    { freq: 261.63, duration: 0.1, cutoff: 850, gain: 0.11 },
    { freq: 329.63, duration: 0.12, delay: 0.075, cutoff: 950, gain: 0.11 },
    { freq: 392, duration: 0.22, delay: 0.15, cutoff: 1100, gain: 0.12 },
  ],
}

let audioCtx: AudioContext | null = null

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  try {
    if (!audioCtx || audioCtx.state === 'closed') audioCtx = new Ctor()
    if (audioCtx.state === 'suspended') void audioCtx.resume().catch(() => {})
    return audioCtx
  } catch {
    // Sound is optional: unavailable audio devices must not interrupt navigation.
    return null
  }
}

export function playBigPictureTone(
  type: BigPictureSoundType,
  enabled: boolean,
  volume: number,
): void {
  if (!enabled || volume <= 0) return
  const clampedVol = Math.min(1, Math.max(0, volume))
  const ctx = getAudioContext()
  if (!ctx) return

  const steps = SOUND_PRESETS[type]
  const now = ctx.currentTime

  for (const step of steps) {
    try {
      const start = now + (step.delay ?? 0)
      const osc = ctx.createOscillator()
      const filter = ctx.createBiquadFilter()
      const gainNode = ctx.createGain()

      osc.type = 'sine'
      osc.frequency.setValueAtTime(step.freq, start)
      if (step.endFreq) {
        osc.frequency.exponentialRampToValueAtTime(step.endFreq, start + step.duration)
      }

      filter.type = 'lowpass'
      filter.frequency.setValueAtTime(step.cutoff, start)
      filter.Q.setValueAtTime(0.7, start)

      const peak = step.gain * clampedVol
      gainNode.gain.setValueAtTime(0.0001, start)
      gainNode.gain.linearRampToValueAtTime(peak, start + 0.006)
      gainNode.gain.exponentialRampToValueAtTime(0.0001, start + step.duration)

      osc.connect(filter)
      filter.connect(gainNode)
      gainNode.connect(ctx.destination)

      osc.start(start)
      osc.stop(start + step.duration + 0.015)
    } catch {}
  }
}
