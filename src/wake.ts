export type WakeState = 'off' | 'active' | 'fallback' | 'denied' | 'unsupported'

type Listener = (state: WakeState) => void

export function createWakeController(videoUrl: string) {
  let want = false
  let sentinel: WakeLockSentinel | null = null
  let video: HTMLVideoElement | null = null
  let state: WakeState = 'unsupported'
  const listeners = new Set<Listener>()

  const emit = (next: WakeState) => {
    state = next
    for (const listener of listeners) listener(next)
  }

  const stopVideo = () => {
    if (!video) return
    video.pause()
    video.removeAttribute('src')
    video.load()
    video.remove()
    video = null
  }

  const startVideo = async (): Promise<boolean> => {
    if (!video) {
      video = document.createElement('video')
      video.setAttribute('playsinline', '')
      video.muted = true
      video.loop = true
      video.src = videoUrl
      video.setAttribute('aria-hidden', 'true')
      video.style.cssText = 'position:fixed;inline-size:1px;block-size:1px;opacity:0;pointer-events:none'
      document.body.appendChild(video)
    }
    try {
      await video.play()
      return true
    } catch {
      return false
    }
  }

  const acquire = async (): Promise<WakeState> => {
    if (!want) {
      emit('off')
      return 'off'
    }
    if ('wakeLock' in navigator) {
      try {
        sentinel = await navigator.wakeLock.request('screen')
        sentinel.addEventListener('release', () => {
          sentinel = null
        })
        stopVideo()
        emit('active')
        return 'active'
      } catch {
        sentinel = null
      }
    }
    const playing = await startVideo()
    const next: WakeState = playing ? 'fallback' : 'wakeLock' in navigator ? 'denied' : 'unsupported'
    emit(next)
    return next
  }

  const release = () => {
    want = false
    void sentinel?.release().catch(() => undefined)
    sentinel = null
    stopVideo()
    emit('off')
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && want) void acquire()
  })

  document.addEventListener(
    'pointerdown',
    () => {
      if (want && state !== 'active' && state !== 'fallback') void acquire()
    },
    { passive: true },
  )

  return {
    setWant(next: boolean) {
      if (!next) {
        release()
        return
      }
      want = true
      void acquire()
    },
    get state() {
      return state
    },
    subscribe(listener: Listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
