import { describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import type { Pinia } from 'pinia'
import { createPinia, setActivePinia } from 'pinia'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'

// Раздел FAQ (change faq, приказ 22.12 order:87): мини-гайды с поиском и ссылками на
// разделы. Клиентский поиск по заголовку и тексту; статья — по адресу /faq/<id>;
// статьи с меткой аудитории видит только адресованная роль (Ф2: право раньше списка);
// механика — схема плюс текст (К6, StateMachineDiagram). Реальный роутер с двумя
// адресами раздела — клик по ссылке проверяется сменой адреса (Н5: адрес строит роутер).

import FaqView from '../src/views/FaqView.vue'
import { FAQ_ARTICLES } from '../src/faq/articles'
import { useAuth } from '../src/stores/auth'
import { trailFor } from '../src/layouts/breadcrumbs'

async function mountFaq(initial = '/faq', role: string | null = 'employee')
  : Promise<{ w: ReturnType<typeof mount>; router: ReturnType<typeof createRouter> }> {
  const pinia = createPinia()
  setActivePinia(pinia)
  useAuth().me = { id: 1, email: 'backendov_b_b@itgri.ru', full_name: 'Бэкендов Борис',
    role, roles: role ? [role] : [], permissions: [], has_subordinates: false } as never
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/faq', component: FaqView },
      { path: '/faq/:id', component: FaqView },
    ],
  })
  await router.push(initial)
  await router.isReady()
  const w = mount(FaqView, {
    global: { plugins: [pinia as Pinia, router, [PrimeVue, { theme: { preset: Aura } }]] },
  })
  await flushPromises()
  return { w, router }
}

const el = (w: ReturnType<typeof mount>, t: string) => w.find(`[data-testid="${t}"]`)
const items = (w: ReturnType<typeof mount>) => w.findAll('[data-testid="faq-item"]')
const titles = (w: ReturnType<typeof mount>) => items(w).map((i) => i.find('b').text())

async function setSearch(w: ReturnType<typeof mount>, value: string) {
  await el(w, 'faq-search').setValue(value)
  await flushPromises()
}

describe('раздел FAQ — список и поиск', () => {
  it('статьи для роли перечислены: заголовок, короткое описание, дата обновления', async () => {
    const { w } = await mountFaq()
    expect(items(w).length, 'все статьи без аудитории').toBe(
      FAQ_ARTICLES.filter((a) => !a.audience).length)
    expect(titles(w)).toContain('Анкета и самооценка — два отдельных события')
    const row = items(w).find((i) => i.text().includes('Как выбрать пиров'))!
    expect(row.text()).toContain('Обновлено')
    expect(row.text()).toMatch(/\d{2}\.\d{2}\.\d{4}/)
  })

  it('[Ф2] админ-статья скрыта у сотрудника и видна администратору', async () => {
    const { w } = await mountFaq('/faq', 'employee')
    expect(titles(w)).not.toContain('Что происходит при отмене цикла')
    const admin = await mountFaq('/faq', 'admin')
    expect(titles(admin.w)).toContain('Что происходит при отмене цикла')
  })

  it('поиск по заголовку сужает список; поиск по тексту статьи тоже находит', async () => {
    const { w } = await mountFaq('/faq', 'admin')
    await setSearch(w, 'отмене')
    expect(titles(w)).toEqual(['Что происходит при отмене цикла'])
    await setSearch(w, 'залоченными')
    expect(titles(w)).toEqual(['Как выбрать пиров и уйти с анкетой на согласование'])
  })

  it('пустой результат поиска — состояние с подсказкой (К5)', async () => {
    const { w } = await mountFaq()
    await setSearch(w, 'qqqq-нет-такого')
    expect(items(w).length).toBe(0)
    expect(el(w, 'faq-empty').text()).toContain('ничего не нашлось')
  })
})

describe('статья — адрес /faq/<id>', () => {
  it('заголовок, дата, шаги и ссылки разделов (order:87: «ссылки на разделы должны быть»)', async () => {
    const { w } = await mountFaq('/faq/peers-and-submit')
    expect(el(w, 'faq-article-title').text()).toBe('Как выбрать пиров и уйти с анкетой на согласование')
    expect(el(w, 'faq-article').text()).toContain('Обновлено')
    const links = w.findAll('[data-testid="faq-article"] a').map((a) => a.attributes('href'))
    expect(links).toContain('/assessments')
    expect(links).toContain('/self-reviews')
  })

  it('клик по ссылке списка открывает статью адресом /faq/<id> (Н5)', async () => {
    const { w, router } = await mountFaq('/faq')
    await items(w)[0]!.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toMatch(/^\/faq\/[\w-]+$/)
  })

  it('машина-схема механики рендерится (К6: схема плюс текст)', async () => {
    const { w } = await mountFaq('/faq/cancel-cycle', 'admin')
    expect(el(w, 'sm-diagram').exists()).toBe(true)
    expect(el(w, 'faq-article').text()).toContain('Отмена цикла')
  })

  it('неизвестный адрес статьи — состояние с подсказкой (К5)', async () => {
    const { w } = await mountFaq('/faq/net-takoj')
    expect(el(w, 'faq-missing').exists()).toBe(true)
    expect(el(w, 'faq-article').exists()).toBe(false)
  })

  it('без выбранной статьи — панель с подсказкой «выберите статью» (К5)', async () => {
    const { w } = await mountFaq('/faq')
    expect(el(w, 'faq-choose').exists()).toBe(true)
    expect(el(w, 'faq-choose').text()).toContain('Выберите статью')
  })

  it('крошки статьи: «Perf Review › FAQ › <статья>», «FAQ» — пункт меню, статья — не ссылка (Н1/Н6)', () => {
    const trail = trailFor('/faq/peers-and-submit', '/assessments',
      'Как выбрать пиров и уйти с анкетой на согласование')
    expect(trail.map((c) => c.label)).toEqual(
      ['Perf Review', 'FAQ', 'Как выбрать пиров и уйти с анкетой на согласование'])
    expect(trail[1]!.to).toBe('/faq')
    expect(trail[2]!.to).toBeUndefined()
  })
})

describe('данные статей — контракт для гварда L10', () => {
  it('id уникальны, updated — дата ISO, ссылки внутренние', () => {
    const ids = FAQ_ARTICLES.map((a) => a.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const a of FAQ_ARTICLES) {
      expect(a.updated, a.id).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      for (const l of a.links) expect(l.to.startsWith('/'), `${a.id}: ${l.to}`).toBe(true)
      expect(a.blocks.length, a.id).toBeGreaterThan(0)
    }
  })
})
