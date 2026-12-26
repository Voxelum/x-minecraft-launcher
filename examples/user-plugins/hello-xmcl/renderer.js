/// <reference path="../plugin-api.d.ts" />

/**
 * The renderer part of the plugin.
 *
 * This runs in the launcher window with the launcher Vue runtime. There is no
 * JSX/template compiler involved: use `ctx.vue.h(...)` render functions. Any
 * string is valid plugin code as long as it is syntactically valid JavaScript.
 *
 * @type {XMCLPlugin.RendererModule}
 */
module.exports = {
  activate(ctx) {
    const { h, ref, defineComponent } = ctx.vue

    // A banner rendered above the instance page content.
    const HomeBanner = defineComponent({
      setup() {
        const pong = ref('')
        ctx.ipc.invoke('ping', 'renderer').then((value) => {
          pong.value = value
        }).catch(() => { })

        return () => h('div', {
          style: {
            margin: '12px 12px 0',
            padding: '14px 18px',
            borderRadius: '12px',
            background: 'linear-gradient(120deg, rgba(76,175,80,.22), rgba(33,150,243,.18))',
            border: '1px solid rgba(255,255,255,.14)',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            fontSize: '14px',
          },
        }, [
          h('span', { style: { fontSize: '22px' } }, '👋'),
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: '2px' } }, [
            h('strong', 'Hello from a user plugin'),
            h('span', { style: { opacity: '.75' } }, 'This card is plain JavaScript loaded at runtime. No build step.'),
            pong.value
              ? h('span', { style: { opacity: '.6', fontSize: '12px' } }, pong.value)
              : null,
          ]),
        ])
      },
    })

    // A full page registered into the launcher router.
    const HelloPage = defineComponent({
      setup() {
        const count = ref(0)
        return () => h('div', { style: { padding: '24px' } }, [
          h('h1', { style: { fontSize: '26px', fontWeight: '700', marginBottom: '8px' } }, 'Hello XMCL'),
          h('p', { style: { opacity: '.8', marginBottom: '16px' } },
            'This route, page and sidebar entry are provided by the hello-xmcl plugin.'),
          h('button', {
            style: {
              padding: '8px 16px',
              borderRadius: '8px',
              border: '1px solid rgba(255,255,255,.2)',
              background: 'rgba(255,255,255,.08)',
              color: 'inherit',
              cursor: 'pointer',
            },
            onClick: () => { count.value++ },
          }, `Clicked ${count.value} times`),
        ])
      },
    })

    // `home.page.before` renders on the home / mods / saves ... pages.
    ctx.ui.addToSlot('home.page.before', HomeBanner, { order: 10 })
    ctx.ui.addRoute({ path: '/hello-xmcl', name: 'hello-xmcl', component: HelloPage })
    ctx.ui.addSidebarItem({ title: 'Hello XMCL', icon: 'waving_hand', to: '/hello-xmcl', order: 100 })

    // Inject a small stylesheet; it is removed automatically on reload.
    ctx.ui.addCss(`
      .hello-xmcl-accent { color: rgb(var(--v-theme-primary)); }
    `)

    ctx.logger.log('hello-xmcl renderer activated')
  },

  deactivate() {
    // Route, sidebar item, slot and CSS registrations are removed by the host.
  },
}
