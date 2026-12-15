/// <reference path="../plugin-api.d.ts" />

/**
 * A plugin manager implemented *as a user plugin*. It exercises the whole API:
 * a route, a sidebar entry, injected CSS, renderer/main IPC, plugin list
 * management and hot reload.
 *
 * @type {XMCLPlugin.RendererModule}
 */
module.exports = {
  activate(ctx) {
    const { h, ref, defineComponent, onMounted } = ctx.vue

    const PluginsPage = defineComponent({
      setup() {
        const entries = ref([])
        const busy = ref(false)
        const error = ref('')
        const hostVersion = ref('')

        const refresh = async () => {
          try {
            entries.value = await ctx.plugins.list()
          } catch (e) {
            error.value = e && e.message ? e.message : String(e)
          }
        }

        const run = async (action) => {
          busy.value = true
          error.value = ''
          try {
            await action()
          } catch (e) {
            error.value = e && e.message ? e.message : String(e)
          } finally {
            busy.value = false
          }
        }

        onMounted(() => {
          void refresh()
          ctx.ipc.invoke('version').then((value) => { hostVersion.value = value }).catch(() => { })
        })

        const button = (label, onClick, disabled) => h('button', {
          class: 'xmcl-plugin-button',
          disabled: disabled || busy.value,
          onClick,
        }, label)

        const renderRow = (entry) => h('div', { class: 'xmcl-plugin-row' }, [
          h('div', { class: 'xmcl-plugin-info' }, [
            h('div', { class: 'xmcl-plugin-title' }, [
              h('strong', entry.name),
              h('span', { class: 'xmcl-plugin-version' }, `v${entry.version}`),
              h('span', {
                class: entry.enabled ? 'xmcl-plugin-badge xmcl-plugin-badge--on' : 'xmcl-plugin-badge',
              }, entry.enabled ? 'enabled' : 'disabled'),
            ]),
            entry.description ? h('div', { class: 'xmcl-plugin-desc' }, entry.description) : null,
            entry.error ? h('div', { class: 'xmcl-plugin-error' }, entry.error) : null,
            h('div', { class: 'xmcl-plugin-meta' }, [
              `id: ${entry.id}`,
              entry.hasMain
                ? (entry.loaded ? 'main loaded' : 'main not loaded')
                : 'renderer only',
              entry.hasMain && entry.hasRenderer ? 'renderer' : null,
            ].filter(Boolean).join(' · ')),
          ]),
          h('div', { class: 'xmcl-plugin-actions' }, [
            button(entry.enabled ? 'Disable' : 'Enable', () => {
              void run(async () => {
                entries.value = await ctx.plugins.setEnabled(entry.id, !entry.enabled)
              })
            }),
          ]),
        ])

        return () => h('div', { class: 'xmcl-plugins-page' }, [
          h('div', { class: 'xmcl-plugins-head' }, [
            h('div', {}, [
              h('h1', { class: 'xmcl-plugins-title' }, 'Plugins'),
              h('p', { class: 'xmcl-plugins-subtitle' },
                'User plugins are plain JavaScript folders loaded at runtime. No build step, no restart.',
                hostVersion.value ? ` Launcher ${hostVersion.value}.` : ''),
            ]),
            h('div', { class: 'xmcl-plugin-actions' }, [
              button('Reload all', () => {
                void run(async () => { entries.value = await ctx.plugins.reload() })
              }),
              button('Open folder', () => {
                void run(() => ctx.plugins.openDirectory())
              }),
            ]),
          ]),
          error.value ? h('div', { class: 'xmcl-plugin-error xmcl-plugin-error--box' }, error.value) : null,
          entries.value.length === 0
            ? h('div', { class: 'xmcl-plugin-empty' }, [
              'No plugins installed yet. Copy a plugin folder into the user plugins directory and press "Reload all".',
            ])
            : h('div', { class: 'xmcl-plugin-list' }, entries.value.map(renderRow)),
        ])
      },
    })

    ctx.ui.addRoute({ path: '/plugins', name: 'user-plugin-manager', component: PluginsPage })
    ctx.ui.addSidebarItem({ title: 'Plugins', icon: 'widgets', to: '/plugins', order: 90 })

    ctx.ui.addCss(`
      .xmcl-plugins-page {
        box-sizing: border-box;
        max-width: 980px;
        margin: 0 auto;
        padding: 28px 24px 48px;
      }
      .xmcl-plugins-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 16px;
        flex-wrap: wrap;
        margin-bottom: 20px;
      }
      .xmcl-plugins-title {
        margin: 0 0 6px;
        font-size: 26px;
        font-weight: 700;
      }
      .xmcl-plugins-subtitle {
        margin: 0;
        opacity: 0.72;
        font-size: 14px;
        line-height: 1.5;
      }
      .xmcl-plugin-list {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .xmcl-plugin-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        padding: 14px 16px;
        border-radius: 12px;
        border: 1px solid rgba(255, 255, 255, 0.12);
        background: rgba(255, 255, 255, 0.04);
      }
      .xmcl-plugin-info {
        min-width: 0;
      }
      .xmcl-plugin-title {
        display: flex;
        align-items: baseline;
        gap: 8px;
        flex-wrap: wrap;
        font-size: 15px;
      }
      .xmcl-plugin-version {
        opacity: 0.6;
        font-size: 12px;
      }
      .xmcl-plugin-badge {
        padding: 1px 7px;
        border-radius: 999px;
        font-size: 11px;
        background: rgba(255, 255, 255, 0.1);
        opacity: 0.8;
      }
      .xmcl-plugin-badge--on {
        background: rgba(76, 175, 80, 0.22);
        opacity: 1;
      }
      .xmcl-plugin-desc {
        margin-top: 4px;
        opacity: 0.72;
        font-size: 13px;
      }
      .xmcl-plugin-meta {
        margin-top: 6px;
        opacity: 0.5;
        font-size: 12px;
      }
      .xmcl-plugin-actions {
        display: flex;
        gap: 8px;
        flex-shrink: 0;
      }
      .xmcl-plugin-button {
        padding: 7px 14px;
        border-radius: 8px;
        border: 1px solid rgba(255, 255, 255, 0.2);
        background: rgba(255, 255, 255, 0.08);
        color: inherit;
        cursor: pointer;
        font-size: 13px;
      }
      .xmcl-plugin-button:hover:not(:disabled) {
        background: rgba(255, 255, 255, 0.16);
      }
      .xmcl-plugin-button:disabled {
        cursor: default;
        opacity: 0.45;
      }
      .xmcl-plugin-error {
        margin-top: 6px;
        color: rgb(var(--v-theme-error, 244 67 54));
        font-size: 12px;
        white-space: pre-wrap;
      }
      .xmcl-plugin-error--box {
        margin-bottom: 16px;
        padding: 12px 14px;
        border-radius: 10px;
        border: 1px solid rgba(244, 67, 54, 0.4);
        background: rgba(244, 67, 54, 0.1);
      }
      .xmcl-plugin-empty {
        padding: 28px;
        text-align: center;
        opacity: 0.7;
        border: 1px dashed rgba(255, 255, 255, 0.2);
        border-radius: 12px;
      }
    `)

    ctx.logger.log('plugin-manager renderer activated')
  },
}
