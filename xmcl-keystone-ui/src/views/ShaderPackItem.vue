<template>
  <MarketItem
    :item="pack"
    :selection-mode="selectionMode"
    :selected="selected"
    :has-update="hasUpdate"
    :checked="checked"
    :dense="dense"
    :height="itemHeight"
    :indent="indent"
    :indent-color="indentColor"
    :get-context-menu-items="getContextMenuItems"
    :install="install"
    @click="emit('click', $event)"
    @checked="emit('check', $event)"
  >
    <!-- 译制版本跟随原包显示在同一张卡片上，用「译」标签区分 -->
    <template #title-chip>
      <v-chip
        v-if="translatedLocales.length > 0"
        size="x-small"
        label
        variant="tonal"
        color="primary"
        :title="translatedLocales.join(', ')"
      >
        <v-icon start size="x-small">translate</v-icon>
        {{ t('shaderPack.translate.badge') }}
      </v-chip>
    </template>
  </MarketItem>
</template>
<script setup lang="ts">
import { useAiVisible } from '@/composables/aiVisibility'
import MarketItem from '@/components/MarketItem.vue'
import { useService } from '@/composables'
import { useDialog } from '@/composables/dialog'
import { ContextMenuItem } from '@/composables/contextMenu'
import { kInstance } from '@/composables/instance'
import { ShaderPackProject } from '@/composables/shaderPackSearch'
import { injection } from '@/util/inject'
import { ProjectEntry } from '@/util/search'
import { getTranslatedShaderPackLocale, isTranslatedShaderPackFileName } from '@/util/shaderPackLangClient'
import { BaseServiceKey, InstanceShaderPacksServiceKey } from '@xmcl/runtime-api'
import { computed } from 'vue'

const aiVisible = useAiVisible()
const props = defineProps<{
  pack: ShaderPackProject
  selectionMode: boolean
  checked: boolean
  selected: boolean
  hasUpdate?: boolean
  dense?: boolean
  itemHeight?: number
  indent?: boolean
  indentColor?: string
  getContextMenuItems?: (item: ShaderPackProject) => ContextMenuItem[]
  install: (p: ProjectEntry) => Promise<void>
}>()

const emit = defineEmits<{
  (event: 'click', pack: ShaderPackProject): void
  (event: 'check', pack: ShaderPackProject): void
  (event: 'install', pack: ShaderPackProject): void
}>()

const { t } = useI18n()
const { showItemInDirectory } = useService(BaseServiceKey)
const { uninstall } = useService(InstanceShaderPacksServiceKey)
const { path } = injection(kInstance)
const { show: showLangTranslate } = useDialog('shaderpack-lang-translate')

/** 该卡片下已存在的译制包语言，用于显示「译」标签及提示 */
const translatedLocales = computed(() => props.pack.installed
  .map(file => file.fileName || file.path.split(/[\\/]/).pop() || '')
  .filter(name => isTranslatedShaderPackFileName(name))
  .map(name => getTranslatedShaderPackLocale(name)!)
  .filter(Boolean))

const getContextMenuItems = () => {
  const all = [] as ContextMenuItem[]
  // 每张卡只对应一个 zip（原包和译制包已拆成两张卡），所有操作都锁定这个文件
  const file = props.pack.installed[0]
  if (file) {
    const fileName = file.fileName || file.path.split(/[\\/]/).pop() || props.pack.title
    all.push({
      // 菜单里展示文件名而不是完整路径，避免长路径不可读
      text: t('shaderPack.showFile', { file: fileName }),
      onClick: () => {
        showItemInDirectory(file.path)
      },
      icon: 'folder',
      section: 'action',
    })
    if (aiVisible.value) {
      all.push({
        // AI 语言翻译：直接传入资源的绝对路径，避免渲染进程自行拼接共享目录
        text: t('shaderPack.translate.menu'),
        onClick: () => {
          showLangTranslate({
            instancePath: path.value,
            packPath: file.path,
            fileName,
            packName: props.pack.title,
            // 资源扫描器算好的 sha1，主进程用它复制元数据并写入来源标记
            sourceHash: file.hash,
          })
        },
        icon: 'translate',
        section: 'action',
      })
    }
    all.push({
      text: t('delete.name', { name: props.pack.title }),
      onClick: () => {
        uninstall({ path: path.value, files: props.pack.installed.map(f => f.path) })
      },
      icon: 'delete',
      color: 'error',
      section: 'danger',
    })
  }
  // if (id) {
  //   all.push({
  //     text: t('mod.showInModrinth'),
  //     onClick: () => {
  //       goModrinthProject(id)
  //     },
  //     icon: 'xmcl:modrinth',
  //   })
  // }
  return all.concat(props.getContextMenuItems?.(props.pack) ?? [])
}

</script>
