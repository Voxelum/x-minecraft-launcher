// @ts-nocheck
import ShaderBase, { VANTA } from 'vanta/src/_shaderBase.js'
import * as THREE from 'three'
import { isWebGLContextCreationError } from '../util/webgl'

import halo from './halo.glsl?raw'

class Halo extends ShaderBase {
  getDefaultOptions() {
    return {
      baseColor: 0x001a59,
      color2: 0xf2e735,
      // backgroundColor: 0x131a43,
      // backgroundColor: 0xdc0820,
      backgroundColor: 0,
      amplitudeFactor: 1.0,
      ringFactor: 1.0,
      rotationFactor: 1.0,
      // 0 = dark theme, 1 = light theme. Only affects the visible on-screen
      // pass; the feedback buffer is always kept in native dark space.
      lightTheme: 0,
      xOffset: 0,
      yOffset: 0,
      size: 1.5,
      speed: 1.0,
      mouseEase: true,
      // scaleMobile: window.devicePixelRatio,
      // scale: window.devicePixelRatio,
      scaleMobile: 1,
      scale: 1,
    }
  }

  onInit() {
    const pars = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat }
    const ww = this.width * window.devicePixelRatio / this.scale
    const hh = this.height * window.devicePixelRatio / this.scale
    this.bufferTarget = new THREE.WebGLRenderTarget(ww, hh, pars)
    this.bufferFeedback = new THREE.WebGLRenderTarget(ww, hh, pars)
  }

  initBasicShader(fragmentShader, vertexShader) {
    super.initBasicShader(fragmentShader, vertexShader)
    this.uniforms.iBuffer = {
      type: 't',
      value: this.bufferTarget.texture,
    }
    // 1 while drawing the visible frame, 0 while drawing into the feedback
    // buffer. Lets the shader remap colors for the light theme on screen only.
    this.uniforms.iScreenPass = {
      type: 'f',
      value: 1,
    }
  }

  onUpdate() {
    this.uniforms.iBuffer.value = this.bufferFeedback.texture

    const renderer = this.renderer
    // Render the feedback buffer in the shader's native (dark) color space.
    this.uniforms.iScreenPass.value = 0
    renderer.setRenderTarget(this.bufferTarget)
    // renderer.clear()
    renderer.render(this.scene, this.camera)
    renderer.setRenderTarget(null)
    renderer.clear()

    // Swap, to prevent shader using the same input as output
    const temp = this.bufferTarget
    this.bufferTarget = this.bufferFeedback
    this.bufferFeedback = temp

    // The subsequent on-screen render (run by the base animation loop) may
    // remap the color for the light theme.
    this.uniforms.iScreenPass.value = 1
  }

  onResize() {
    if (this.bufferTarget) {
      const ww = this.width * window.devicePixelRatio / this.scale
      const hh = this.height * window.devicePixelRatio / this.scale
      this.bufferTarget.setSize(ww, hh)
      this.bufferFeedback.setSize(ww, hh)
    }
  }

  resize() {
    // Vanta's one-shot resize frame may still fire after destroy().
    if (this.renderer) super.resize()
  }

  onDestroy() {
    this.bufferTarget?.dispose()
    this.bufferFeedback?.dispose()
    this.bufferTarget = null
    this.bufferFeedback = null
    this.renderer?.dispose()
  }

  destroy() {
    const renderer = this.renderer
    // Vanta's own init fallback may have already detached the canvas.
    if (renderer && renderer.domElement.parentNode !== this.el) this.renderer = null
    super.destroy()
    renderer?.dispose()
  }
}

Halo.prototype.fragmentShader = halo

interface HaloEffect {
  setOptions(options: { lightTheme: number }): void
  destroy(): void
}

export default function initHalo(el: HTMLElement, lightTheme: number): HaloEffect | undefined {
  try {
    return new Halo({ el, THREE, lightTheme })
  } catch (error) {
    if (!isWebGLContextCreationError(error)) throw error
    // Vanta stores the instance before initThree(), which can throw before
    // the constructor returns and before listeners or frames are installed.
    const effect = VANTA.current
    if (effect instanceof Halo && effect.el === el && !effect.renderer) effect.destroy()
  }
}
