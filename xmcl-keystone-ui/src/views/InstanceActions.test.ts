import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

it('confirms the displayed deletion without reinitializing the save choice', () => {
  const dialog = readFileSync(new URL('./AppInstanceDeleteDialog.vue', import.meta.url), 'utf8')
  const confirmation = dialog.split('const doDelete = async () => {')[1].split('await remove(')[0]
  expect(confirmation).not.toMatch(/resolveTarget\(|refreshSavesChoice\(/)
  expect(confirmation).toContain('const instancePath = path.value\n')
  expect(dialog).toContain('remove(instancePath, deleteFiles.value, savesAction)')
})

it('binds gamepad X to the same server action and disabled state as the button', () => {
  const server = readFileSync(new URL('./ServerInstance.vue', import.meta.url), 'utf8')
  const binding = server.split("useGamepadAction('X', {")[1].split('})')[0]
  expect(binding).toContain('handler: onLaunchToggleClick')
  expect(binding).toContain('disabled: () => launchDisabled.value')
  expect(server).toMatch(/:disabled="launchDisabled"\s+@click="onLaunchToggleClick"/)
})
