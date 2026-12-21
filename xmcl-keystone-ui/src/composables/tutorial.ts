import { injection } from '@/util/inject'
import { DriveStep } from 'driver.js'
import { InjectionKey, Ref } from 'vue'

export const kTutorial: InjectionKey<ReturnType<typeof useTutorialModel>> = Symbol('tutorial')

export function useTutorialModel() {
  const { t } = useI18n()
  const steps = ref([] as DriveStep[])

  function filterValidSteps(inputSteps: DriveStep[]): DriveStep[] {
    return inputSteps.filter((step) => {
      if (!step.element) return true
      if (typeof step.element === 'string') {
        return !!document.querySelector(step.element)
      }
      if (step.element instanceof Element) {
        return true
      }
      return false
    })
  }

  const defaultSteps = computed<DriveStep[]>(() => [
    {
      element: '#my-stuff-button',
      popover: {
        title: t('userAccount.add'),
        description: t('tutorial.userAccountDescription'),
      },
    },
    {
      element: '#create-instance-button',
      popover: {
        title: t('instances.add'),
        description: t('tutorial.instanceAddDescription'),
      },
    },
    {
      element: '#launch-button',
      popover: {
        title: t('launch.launch'),
        description: t('tutorial.launchDescription'),
      },
    },
    {
      element: '#tutor-button',
      popover: {
        title: t('help'),
        description: t('tutorial.helpDescription'),
      },
    },
    {
      element: '#feedback-button',
      popover: {
        title: t('feedback.name'),
        description: t('tutorial.feedbackDescription'),
      },
    },
  ])

  function scrollStepToTop(el: Element) {
    const section = el.closest('section')
    if (!section) {
      const rect = el.getBoundingClientRect()
      if (rect.top >= 0 && rect.bottom <= window.innerHeight) return
      Element.prototype.scrollIntoView.call(el, { behavior: 'instant', block: 'start' })
      return
    }
    const container = section.closest('.scroll-container')
    if (!(container instanceof HTMLElement)) {
      Element.prototype.scrollIntoView.call(section, { behavior: 'instant', block: 'start' })
      return
    }
    const offset = container.classList.contains('has-sticky-tabs') ? 60 : 20
    const target = Math.max(
      0,
      container.scrollTop + section.getBoundingClientRect().top - container.getBoundingClientRect().top - offset,
    )
    if (Math.abs(target - container.scrollTop) <= 8) return
    container.scrollTo({ top: target, behavior: 'instant' })
  }

  let shadowedEl: Element | null = null

  function shadowHighlightScroll(el: Element) {
    if (shadowedEl === el) return
    unshadowHighlightScroll()
    if (Object.prototype.hasOwnProperty.call(el, 'scrollIntoView')) return
    Object.defineProperty(el, 'scrollIntoView', {
      value: () => {},
      configurable: true,
      writable: true,
    })
    shadowedEl = el
  }

  function unshadowHighlightScroll() {
    if (shadowedEl && Object.prototype.hasOwnProperty.call(shadowedEl, 'scrollIntoView')) {
      Reflect.deleteProperty(shadowedEl, 'scrollIntoView')
    }
    shadowedEl = null
  }

  let ringEl: HTMLElement | null = null
  let ringTarget: Element | null = null

  function updateRing(el: Element) {
    if (!ringEl) return
    const r = el.getBoundingClientRect()
    ringEl.style.left = `${r.left - 2}px`
    ringEl.style.top = `${r.top - 2}px`
    ringEl.style.width = `${r.width + 4}px`
    ringEl.style.height = `${r.height + 4}px`
    ringEl.style.borderRadius = getComputedStyle(el).borderRadius
  }

  function showRing(el: Element) {
    ringTarget = el
    if (!ringEl) {
      ringEl = document.createElement('div')
      ringEl.className = 'xmcl-tour-ring'
      document.body.appendChild(ringEl)
    }
    updateRing(el)
    requestAnimationFrame(syncRing)
  }

  function hideRing() {
    ringTarget = null
    if (ringEl) {
      ringEl.remove()
      ringEl = null
    }
  }

  function syncRing() {
    if (ringEl && ringTarget && ringTarget.isConnected) updateRing(ringTarget)
  }

  async function start() {
    const rawSteps = steps.value.length > 0 ? steps.value : defaultSteps.value
    let activeSteps = filterValidSteps(rawSteps)
    if (activeSteps.length === 0) {
      activeSteps = filterValidSteps(defaultSteps.value)
      if (activeSteps.length === 0) return
    }

    const { driver } = await import('driver.js')
    await import('driver.js/dist/driver.css')
    await import('../assets/driver.css')
    const driverObj = driver({
      popoverClass: 'driverjs-theme',
      nextBtnText: t('shared.next'),
      prevBtnText: t('shared.previous'),
      doneBtnText: t('tutorial.done'),
      showProgress: true,
      progressText: '{{current}} / {{total}}',
      stagePadding: 8,
      stageRadius: 10,
      popoverOffset: 12,
      animate: true,
      allowClose: true,
      onHighlightStarted: (el) => {
        if (!el) return
        scrollStepToTop(el)
        shadowHighlightScroll(el)
        showRing(el)
      },
      onDeselected: (el) => {
        if (el === shadowedEl) unshadowHighlightScroll()
        hideRing()
      },
      onDestroyed: () => {
        unshadowHighlightScroll()
        hideRing()
        document.removeEventListener('scroll', driverObj.refresh, true)
        window.removeEventListener('scroll', syncRing, true)
        window.removeEventListener('resize', syncRing)
      },
      steps: activeSteps,
    })
    document.addEventListener('scroll', driverObj.refresh, true)
    window.addEventListener('scroll', syncRing, true)
    window.addEventListener('resize', syncRing)
    driverObj.drive()
  }

  return {
    steps,
    start,
  }
}

export function useTutorial(steps: Ref<DriveStep[]>) {
  const tutor = injection(kTutorial)
  onMounted(() => {
    tutor.steps.value = steps.value
    watch(steps, (newSteps) => {
      tutor.steps.value = newSteps
    })
  })
  onUnmounted(() => {
    tutor.steps.value = []
  })
}

