export const getExpectedCount = (count: number, unitText = '', fix = 2, unitGap = false) => {
  const abs = Math.abs(count)
  if (abs < 1000) {
    return `${Math.round(abs)}${unitText ? (unitGap ? ' ' : '') + unitText : ''}`
  }
  let value = abs / 1000
  let unit = 'K' + unitText
  if (value >= 1000) {
    value /= 1000
    unit = 'M' + unitText
  }
  if (value >= 1000) {
    value /= 1000
    unit = 'B' + unitText
  }
  return `${value.toFixed(fix)}${unitGap ? ' ' : ''}${unit}`
}

export const getExpectedSize = (size: number, unitText = 'B', fix = 2, unitGap = true) => {
  size = size / 1024
  let unit = 'K' + unitText
  if (size > 1024) {
    size /= 1024
    unit = 'M' + unitText
  }
  if (size > 1024) {
    size /= 1024
    unit = 'G' + unitText
  }
  if (size > 1024) {
    size /= 1024
    unit = 'T' + unitText
  }
  return `${Math.abs(size).toFixed(fix)}${unitGap ? ' ' : ''}${unit}`
}

export const getExpectedSpeed = (
  speed: number,
  unitText = 'B',
  timeUnitText = 's',
  fix = 2,
  unitGap = true,
) => {
  speed = speed / 1024
  let unit = 'K' + unitText
  if (speed > 1024) {
    speed /= 1024
    unit = 'M' + unitText
  }
  if (speed > 1024) {
    speed /= 1024
    unit = 'G' + unitText
  }
  return `${Math.abs(speed).toFixed(fix)}${unitGap ? ' ' : ''}${unit}/${timeUnitText}`
}
