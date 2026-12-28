import { createGlobalState, useLocalStorage } from '@vueuse/core'

/** Presentation preference only: hiding AI must not change the configured provider or history. */
export const useAiVisible = createGlobalState(() =>
  useLocalStorage('showAiFeatures', true, { writeDefaults: false }),
)
