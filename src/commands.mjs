// What the status bar buttons, the command palette and the shortcuts run. Each reads the player
// fresh instead of using the panel's last state, which can be old while the panel is closed.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { runAndSettle } from './settle.mjs'

const VOLUME_STEP = 10

// The worker API can't show a panel, so the song click runs Orca's own CLI. On macOS it ships in
// the app this worker runs from; elsewhere it has to be on PATH.
export function orcaCli(execPath = process.execPath) {
  const app = /^(.+?\.app)\/Contents\//.exec(execPath)?.[1]
  return app ? `${app}/Contents/Resources/bin/orca` : 'orca'
}

// The key Orca runs this plugin under. Installed plugins live in plugins/<publisher>.<id>/<hash>/;
// a development folder is local.<id>.
export function pluginKey(root, id) {
  const [plugins, key] = root.split(/[\\/]/).filter(Boolean).slice(-3)
  return plugins === 'plugins' && key.endsWith(`.${id}`) ? key : `local.${id}`
}

export function createCommands(spotify, { key, cli = orcaCli(), exec = promisify(execFile) }) {
  // Throws what the player says (closed, no permission), so the failure isn't silent.
  const run = async (name, value) => {
    const { state } = await runAndSettle(spotify, name, value)
    if (state.message) throw new Error(state.message)
  }

  const changeVolume = async (by) => {
    const { volume, message } = await spotify.getState()
    if (message) throw new Error(message)
    if (typeof volume !== 'number') throw new Error('This player has no volume control.')
    await run('setVolume', Math.max(0, Math.min(100, volume + by)))
  }

  return {
    playpause: () => run('playpause'),
    next: () => run('next'),
    previous: () => run('previous'),
    volumeUp: () => changeVolume(VOLUME_STEP),
    volumeDown: () => changeVolume(-VOLUME_STEP),
    showPanel: async () => {
      try {
        await exec(cli, ['plugin', 'open', key, '--panel', 'player'], { timeout: 10_000 })
      } catch (error) {
        throw new Error(`Could not open the panel with the orca command. Open it from the right sidebar. (${error.message})`)
      }
    }
  }
}
