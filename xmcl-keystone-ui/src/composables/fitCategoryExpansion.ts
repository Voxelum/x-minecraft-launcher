import { nextTick, type Ref } from 'vue'

export async function fitCategoryExpansion(categories: Ref<boolean>[], fits: () => boolean) {
  for (const expanded of categories) {
    expanded.value = true
    await nextTick()
    if (!fits()) {
      expanded.value = false
      await nextTick()
    }
  }
}
