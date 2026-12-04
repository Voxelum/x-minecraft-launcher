import fontUrl from '@/assets/monocraft-ascii.woff2?url'

/**
 * The font for the name tag above a 3D skin. skinview3d paints the tag in a face called
 * "Minecraft" and falls back to the browser's serif one when there is none. Monocraft, a free
 * font drawn after the game's (SIL Open Font License, src/assets/monocraft-OFL.txt), is added
 * under that name, cut down to the printable ASCII that player names are made of.
 */
let loading: Promise<void> | undefined

export function loadNameTagFont(): Promise<void> {
  loading ??= (async () => {
    try {
      const face = new FontFace('Minecraft', `url(${fontUrl}) format('woff2')`)
      document.fonts.add(await face.load())
    } catch {
      // Without it the tag is still drawn, in the fallback face.
    }
  })()
  return loading
}
