// The status bar items: previous, play/pause, next and the song, hidden when nothing is loaded.
// Their clicks run the commands in commands.mjs. Having a status bar item
// is also what keeps the worker running while the plugin is enabled, so the agent bridge stays
// reachable without the panel open.
//
// It reads the player on its own only as often as the backend allows (the Spotify desktop app and
// Apple Music: every 5 s; Web API: every 30 s, or when the song should end), and takes every
// state the panel or an agent reads in between for free through `show`. The tooltip names Apple
// Music while it is the one playing; Spotify's stays as it was.
export const ITEM_ID = 'now-playing'
export const CONTROL_IDS = ['previous', 'playpause', 'next']
const TEXT_MAX = 64
const TOOLTIP_MAX = 256

const POLL = { applescript: 5000, applemusic: 5000, webapi: 30_000 }
const IDLE_MS = 30_000

const clip = (text, max) => (text.length > max ? text.slice(0, max - 1).trimEnd() + '…' : text)

// What the song item says for a state; null hides it and the buttons.
export function statusBarView(state) {
  const track = state?.track
  if (!track || (state.status !== 'playing' && state.status !== 'paused')) return null
  const label = track.artist ? `${track.title} · ${track.artist}` : track.title
  const where = state.device?.name ? ` on ${state.device.name}` : state.backend === 'applemusic' ? ' in Apple Music' : ''
  return {
    text: clip(label, TEXT_MAX),
    tone: 'success', // Orca's green; it takes no custom colors
    tooltip: clip(`${state.status === 'playing' ? 'Playing' : 'Paused'}: ${track.title}${track.artist ? ` by ${track.artist}` : ''}${where}`, TOOLTIP_MAX)
  }
}

export function createStatusBar({ host, spotify, log = () => {}, setTimer = setTimeout, clearTimer = clearTimeout, now = Date.now }) {
  let timer = null
  const sent = new Map() // the last view sent per item, to skip identical updates
  let stopped = true
  let lastRead = 0

  const update = async (id, view) => {
    const key = JSON.stringify(view)
    if (key === sent.get(id)) return
    sent.set(id, key)
    try {
      await host.call('statusBar.update', view ? { id, visible: true, ...view } : { id, visible: false })
    } catch (error) {
      // An Orca without status bar updates, or one without a window: nothing to show it in.
      log(`status bar: ${error.code ?? error.message}`)
    }
  }

  // Every state anyone read: the panel, an agent, or this item's own poll.
  const show = (state) => {
    lastRead = now()
    const song = statusBarView(state)
    // The button shows what a click does, so it is the opposite of the state.
    const playing = state?.status === 'playing'
    const controls = { previous: {}, playpause: { text: playing ? '⏸\uFE0E' : '▶\uFE0E', tooltip: playing ? 'Pause' : 'Play' }, next: {} }
    for (const id of CONTROL_IDS) void update(id, song && controls[id])
    void update(ITEM_ID, song)
    return state
  }

  const delayAfter = (state) => {
    const base = POLL[spotify.id] ?? POLL.applescript
    if (!state?.track || state.status !== 'playing') return state?.track ? base : Math.max(base, IDLE_MS)
    const left = (state.track.durationMs ?? 0) - (state.positionMs ?? 0)
    // Catch the next song as it starts instead of up to a whole interval late.
    return left > 0 ? Math.max(1000, Math.min(base, left + 1000)) : base
  }

  const tick = async () => {
    timer = null
    if (stopped) return
    let state = null
    const since = now() - lastRead
    const base = POLL[spotify.id] ?? POLL.applescript
    // Someone else read Spotify a moment ago; wait out the rest of the interval.
    if (lastRead && since < base) return schedule(base - since)
    try {
      state = show(await spotify.getState())
    } catch (error) {
      log(`status bar: ${error.message}`)
    }
    schedule(delayAfter(state))
  }

  const schedule = (ms) => {
    if (stopped) return
    clearTimer(timer)
    timer = setTimer(tick, ms)
    timer?.unref?.()
  }

  return {
    show,
    start() {
      if (!stopped) return
      stopped = false
      schedule(0)
    },
    stop() {
      stopped = true
      clearTimer(timer)
      timer = null
    }
  }
}
