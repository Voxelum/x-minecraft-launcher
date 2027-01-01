import { describe, expect, it } from 'vitest'
import { isServerInstallerNetworkFailure } from './repairForgeServer'

describe('isServerInstallerNetworkFailure', () => {
  it('matches socket and connect failures from the installer log', () => {
    expect(
      isServerInstallerNetworkFailure(
        'Server loader installer exited (1)\njava.net.SocketTimeoutException: Read timed out\nat java.net.SocketInputStream.socketRead0',
      ),
    ).toBe(true)
    expect(isServerInstallerNetworkFailure('java.net.ConnectException: Connection refused')).toBe(true)
  })

  it('does not match ordinary installer failures', () => {
    expect(
      isServerInstallerNetworkFailure('The official installer does not match the existing Forge server jar'),
    ).toBe(false)
    expect(isServerInstallerNetworkFailure('Server loader installer exited (1)\nbad manifest')).toBe(false)
  })
})
