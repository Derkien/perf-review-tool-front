import { describe, expect, it } from 'vitest'
import { type Component, KeepAlive, defineComponent, h, watch } from 'vue'
import { RouterView, createMemoryHistory, createRouter } from 'vue-router'
import { flushPromises, mount } from '@vue/test-utils'
import { labelFor, pageLabel, usePageLabel } from '../src/composables/usePageLabel'

/**
 * Подпись страницы привязана к адресу, для которого названа (openspec ui-rules-guard
 * «Хлебные крошки — на каждой странице»): панели разделов админки не размонтируются
 * (KeepAlive), и подпись закрытой карточки не должна перепечатываться на чужую
 * страницу — регрессия: на карточке должности крошки показывали «… › Должности ›
 * Пакет #12» от ранее открытой карточки пакета. Страница называет себя снова, когда
 * меняется её сущность (другой id по тому же маршруту — компонент не перемонтируется).
 */

const Card = defineComponent({
  props: { id: { type: String, required: true } }, // id маршрута — пропсом (props: true у маршрута)
  setup(props) {
    const label = usePageLabel()
    watch(() => props.id, (id) => label.set(id), { immediate: true })
    return () => h('b', props.id)
  },
})

function mountApp() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { render: () => h('u', 'старт') } },
      { path: '/incoming/:id', component: Card, props: true },
      { path: '/positions/:id', component: { render: () => h('i', 'должность') } },
    ],
  })
  // страницы под KeepAlive — как панели разделов админки (router-view слотом:
  // напрямую внутри keep-alive он не работает)
  const shell = defineComponent({
    render: () => h(RouterView, null, {
      default: ({ Component }: { Component: Component | undefined }) =>
        h(KeepAlive, null, { default: () => Component }),
    }),
  })
  const app = mount(shell, { global: { plugins: [router] } })
  return { app, router }
}

describe('usePageLabel: подпись названа для своего адреса', () => {
  it('подпись читается только для адреса, для которого названа', async () => {
    pageLabel.value = null
    const { app, router } = mountApp()
    await router.push('/incoming/12')
    await flushPromises()
    expect(app.text()).toBe('12') // карточка жива
    expect(labelFor('/incoming/12')).toBe('12')

    // карточка пакета осталась в KeepAlive (панели админки не размонтируются),
    // открыта карточка должности без подписи — её крошка «Карточка», не «12»
    await router.push('/positions/3')
    await flushPromises()
    expect(pageLabel.value).not.toBeNull()
    expect(labelFor('/positions/3')).toBeNull()
    expect(labelFor('/incoming/12')).toBe('12')
  })

  it('другой id по тому же маршруту — подпись прежней страницы не подходит', async () => {
    pageLabel.value = null
    const { router } = mountApp()
    await router.push('/incoming/12')
    await flushPromises()
    await router.push('/incoming/13')
    await flushPromises()
    expect(labelFor('/incoming/13')).toBe('13')
    expect(labelFor('/incoming/12')).toBeNull()
  })

  it('размонтирование снимает подпись', async () => {
    pageLabel.value = null
    const { app, router } = mountApp()
    await router.push('/incoming/12')
    await flushPromises()
    app.unmount()
    expect(pageLabel.value).toBeNull()
  })
})
