export type AotNoticeTone = 'success' | 'warning' | 'error' | 'info'

export function getAotNoticeTone(notice: string): AotNoticeTone {
  if (notice === 'complete') return 'success'
  if (notice === 'invalid' || notice === 'cancelled' || notice === 'interrupted' || notice === 'timeout') {
    return 'warning'
  }
  if (
    notice === 'failed' ||
    notice === 'generationFailed' ||
    notice === 'crash' ||
    notice === 'space' ||
    notice === 'cleanup' ||
    notice === 'verify'
  ) {
    return 'error'
  }
  return 'info'
}

export function getAotNoticeIcon(tone: AotNoticeTone): string {
  switch (tone) {
    case 'success':
      return 'check_circle_outline'
    case 'warning':
      return 'warning_amber'
    case 'error':
      return 'error_outline'
    default:
      return 'info_outline'
  }
}
