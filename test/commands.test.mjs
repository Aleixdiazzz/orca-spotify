import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCommands, orcaCli, pluginKey } from '../src/commands.mjs'

function fakePlayer(state) {
  const sent = []
  return {
    sent,
    settle: { tries: 0, stepMs: 0 },
    getState: async () => state,
    command: async (name, value) => (sent.push([name, value]), true)
  }
}

test('buttons send their command, and volume stays within 0 to 100', async () => {
  const player = fakePlayer({ status: 'playing', track: { uri: 'a' }, volume: 95 })
  const commands = createCommands(player, {})
  await commands.playpause()
  await commands.next()
  await commands.previous()
  await commands.volumeUp()
  await commands.volumeDown()
  assert.deepEqual(player.sent, [['playpause', undefined], ['next', undefined], ['previous', undefined], ['setVolume', 100], ['setVolume', 85]])
})

test('says why when the player is closed', async () => {
  const commands = createCommands(fakePlayer({ status: 'closed', message: 'Spotify is not open.' }), {})
  await assert.rejects(commands.next(), /not open/)
  await assert.rejects(commands.volumeUp(), /not open/)
})

test('the song opens the panel of whichever copy is running', async () => {
  const runs = []
  const exec = async (file, args) => void runs.push([file, ...args])
  await createCommands(fakePlayer({}), { key: 'acme.now-playing', cli: 'orca', exec }).showPanel()
  assert.deepEqual(runs, [['orca', 'plugin', 'open', 'acme.now-playing', '--panel', 'player']])
  const failing = createCommands(fakePlayer({}), { key: 'x', cli: 'orca', exec: async () => { throw new Error('ENOENT') } })
  await assert.rejects(failing.showPanel(), /right sidebar/)
})

test('finds its own key and the Orca CLI', () => {
  assert.equal(pluginKey('/Users/a/Library/Application Support/orca/plugins/acme.now-playing/99b5ee/', 'now-playing'), 'acme.now-playing')
  assert.equal(pluginKey('C:\\orca\\plugins\\acme.now-playing\\99b5ee\\', 'now-playing'), 'acme.now-playing')
  assert.equal(pluginKey('/Users/a/code/orca-spotify/', 'now-playing'), 'local.now-playing')
  assert.equal(orcaCli('/Applications/Orca.app/Contents/Frameworks/Orca Helper.app/Contents/MacOS/Orca Helper'), '/Applications/Orca.app/Contents/Resources/bin/orca')
  assert.equal(orcaCli('/usr/bin/node'), 'orca')
})
