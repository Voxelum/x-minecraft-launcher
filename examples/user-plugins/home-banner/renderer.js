/// <reference path="../plugin-api.d.ts" />

/**
 * A minimal renderer-only user plugin.
 *
 * It registers one component in the `home.page.before` slot. The component
 * uses a little of its own logic: a dismiss button and a persisted
 * `dismissed` flag in the plugin-scoped storage.
 *
 * @type {XMCLPlugin.RendererModule}
 */
module.exports = {
  activate(ctx) {
    const { h, ref } = ctx.vue
    const DISMISSED_KEY = 'dismissed'

    const HomeBanner = {
      name: 'HomeBannerExample',
      setup() {
        const visible = ref(!ctx.storage.get(DISMISSED_KEY, false))

        const dismiss = () => {
          visible.value = false
          ctx.storage.set(DISMISSED_KEY, true)
        }

        return () => {
          if (!visible.value) return null
          return h('div', {
            style: {
              margin: '12px 12px 0',
              padding: '14px 18px',
              borderRadius: '12px',
              background: 'linear-gradient(120deg, rgba(76,175,80,.25), rgba(33,150,243,.2))',
              border: '1px solid rgba(255,255,255,.16)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '16px',
            },
          }, [
            h('div', { style: { display: 'flex', flexDirection: 'column', gap: '3px' } }, [
              h('strong', 'Home banner from a user plugin'),
              h('span', { style: { opacity: '.75', fontSize: '13px' } },
                'The home-banner plugin added this through ctx.ui.addToSlot("home.page.before").'),
            ]),
            h('button', {
              style: {
                flexShrink: '0',
                padding: '6px 12px',
                borderRadius: '8px',
                border: '1px solid rgba(255,255,255,.22)',
                background: 'rgba(255,255,255,.08)',
                color: 'inherit',
                cursor: 'pointer',
              },
              onClick: dismiss,
            }, 'Dismiss'),
          ])
        }
      },
    }

    ctx.ui.addToSlot('home.page.before', HomeBanner, {
      id: 'home-banner',
      order: 1,
    })

    ctx.logger.log('home-banner activated')
  },
}
