import { SESSION_GOALS } from './goals'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { nextTick } from 'vue'

vi.mock('../src/api/endpoints', () => ({
  competenciesApi: { sessionGoals: vi.fn(async () => SESSION_GOALS),
    schemasCoverage: vi.fn(async () => []) }, reviewsApi: { cycles: vi.fn(async () => []) } }))
vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))

config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]
config.global.config.warnHandler = () => undefined

import AppConfirmDialog from '../src/components/AppConfirmDialog.vue'
import { useAppConfirm } from '../src/composables/useAppConfirm'

/** стабильная ссылка вместо RouterLink: реальному нужен роутер — здесь важен адрес */
const LinkStub = { template: '<a :href="to"><slot /></a>', props: ['to'] }

function mountDialog() {
  return mount(AppConfirmDialog, { global: { stubs: { teleport: true, RouterLink: LinkStub } } })
}

describe('AppConfirmDialog (fixes9)', () => {
  beforeEach(() => {
    const { state } = useAppConfirm()
    state.value = null
  })

  it('модалка с инпутом: ОК возвращает значение, тело видно', async () => {
    const { state, ask } = useAppConfirm()
    const w = mountDialog()
    const promise = ask({ header: 'Исключить из цикла', inputLabel: 'Причина (необязательно)' })
    await nextTick()
    const html = w.html()
    expect(html).toContain('Исключить из цикла')
    expect(html).toContain('Причина')
    const input = w.find('input[type="text"], input:not([type])')
    await input.setValue('новичок')
    const ok = w.findAll('button').find((b) => b.text() === 'ОК')!
    await ok.trigger('click')
    expect(await promise).toBe('новичок')
  })

  it('Отмена — null: действие не выполняется', async () => {
    const { state, ask } = useAppConfirm()
    const w = mountDialog()
    const promise = ask({ header: 'Удалить?', okLabel: 'Удалить' })
    await nextTick()
    const cancel = w.findAll('button').find((b) => b.text() === 'Отмена')!
    await cancel.trigger('click')
    expect(await promise).toBeNull()
    expect(w.find('.p-dialog').exists()).toBe(false) // модалка закрылась
  })

  it('выбор варианта (choices): ОК отдаёт выбранное, без выбора — ОК заблокирован', async () => {
    const { state, ask } = useAppConfirm()
    const w = mountDialog()
    const promise = ask({
      header: 'Удалить разметку?',
      choices: [{ label: 'Скрыть (soft)', value: 'soft' }, { label: 'Удалить навсегда', value: 'hard' }],
    })
    await nextTick()
    const ok = w.findAll('button').find((b) => b.text() === 'ОК')!
    expect(ok.attributes('disabled')).toBeDefined() // ничего не выбрано
    const hard = w.findAll('button').find((b) => b.text().includes('Удалить навсегда'))!
    await hard.trigger('click')
    await nextTick()
    await w.findAll('button').find((b) => b.text() === 'ОК')!.trigger('click')
    expect(await promise).toBe('hard')
  })
})

// списки в модалке — до пяти записей, остальное ссылкой на полный список
// (change competency-assessor-reconfirmation, design реш. 6)
describe('AppConfirmDialog: блок «детали»', () => {
  beforeEach(() => {
    const { state } = useAppConfirm()
    state.value = null
  })

  it('до пяти записей — списком, ссылки на полный список нет', async () => {
    const { ask } = useAppConfirm()
    const w = mountDialog()
    const promise = ask({
      header: 'Убрать из оценщиков',
      details: [{ label: 'Уйдут на повторное подтверждение (3):', items: [
        { label: 'Иванов — soft', to: '/staff/1?session=11' },
        { label: 'Петров — soft', to: '/staff/2?session=12' },
        { label: 'Сидоров — soft' },
      ] }],
    })
    await nextTick()
    const group = w.find('[data-testid="confirm-details"]')
    expect(group.text()).toContain('Уйдут на повторное подтверждение (3):')
    const items = group.findAll('li').map((li) => li.text())
    expect(items).toEqual(['Иванов — soft', 'Петров — soft', 'Сидоров — soft'])
    expect(group.find('[data-testid="confirm-details-all"]').exists()).toBe(false)
    expect(w.find('[data-testid="confirm-details"]').exists()).toBe(true)
    await w.findAll('button').find((b) => b.text() === 'ОК')!.trigger('click')
    expect(await promise).toBe('')
  })

  it('больше пяти — пять и ссылка «Посмотреть все (8)» на «Сотрудники» с этими восемью', async () => {
    const { ask } = useAppConfirm()
    const w = mountDialog()
    const ids = [3, 5, 7, 9, 11, 13, 15, 17]
    void ask({
      header: 'Деактивировать отсутствующих?',
      details: [{ label: 'Деактивируются (8):',
        items: ids.map((id) => ({ label: `Сотрудник ${id}`, to: `/staff/${id}` })),
        allTo: `/staff?ids=${ids.join(',')}` }],
    })
    await nextTick()
    const group = w.find('[data-testid="confirm-details"]')
    expect(group.findAll('li')).toHaveLength(5)
    const all = group.find('[data-testid="confirm-details-all"]')
    expect(all.text()).toBe('Посмотреть все (8)')
    expect(all.attributes('href')).toBe('/staff?ids=3,5,7,9,11,13,15,17')
  })

  it('клик по записи — переход по её адресу, модалка закрывается отменой', async () => {
    const { ask, state } = useAppConfirm()
    const w = mountDialog()
    const promise = ask({
      header: 'Убрать из оценщиков',
      details: [{ items: [{ label: 'Иванов — soft', to: '/staff/1?session=11' },
        { label: 'Сидоров — soft' }] }],
    })
    await nextTick()
    const link = w.find('[data-testid="confirm-details"] li a')
    expect(link.attributes('href')).toBe('/staff/1?session=11')
    await link.trigger('click')
    expect(state.value).toBeNull()  // закрылась — не остаётся поверх страницы назначения
    expect(await promise).toBeNull()  // действие не выполнено
  })
})
