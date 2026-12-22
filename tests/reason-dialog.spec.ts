import { beforeEach, describe, expect, it, vi } from 'vitest'
import { config, mount } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import Select from 'primevue/select'

// ReasonDialog — единое окно причины прерывания (правило Ф6: «если отмена, то почему,
// аннулировать, то почему и т.д. … ВЕЗДЕ»): пресет из справочника обязателен, комментарий —
// по желанию; запрос делает вызвавший. Мокается только API-слой.
const { items } = vi.hoisted(() => ({ items: vi.fn() }))
vi.mock('../src/api/endpoints', () => ({ dictionariesApi: { items } }))

import ReasonDialog from '../src/components/ReasonDialog.vue'

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

// значения справочника причин (сеет миграция бека, редактирует админ)
const REASONS = ['Ошибка запуска', 'Состав изменился', 'Другое']
type Payload = { reason: string; comment: string }

async function settle(ms = 20) {
  await new Promise((r) => setTimeout(r, ms))
}

function open(onConfirm: (p: Payload) => void = () => {}) {
  return mount(ReasonDialog, {
    props: {
      visible: true, header: 'Отменить цикл?', dictCode: 'cycle-cancel-reason',
      confirmLabel: 'Отменить цикл', onConfirm,
    },
    slots: { default: '<p data-testid="impact">Открытые задания отменяются</p>' },
    global: { stubs: { teleport: true } },
  })
}

/** причина — выбор из справочника (PrimeVue Select): как выбрал пользователь */
async function pick(w: ReturnType<typeof open>, value: string) {
  const select = w.findAllComponents(Select)
    .find((c) => c.attributes('data-testid') === 'reason-preset')!
  select.vm.$emit('update:modelValue', value)
  await settle()
}

const confirmButton = (w: ReturnType<typeof open>) =>
  w.find('[data-testid="reason-dialog"] [data-testid="reason-confirm"]')

describe('ReasonDialog — причина прерывания (Ф6)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    items.mockResolvedValue(REASONS.map((value) => ({ value })))
  })

  it('открытие: причины запрошены из своего справочника; пояснение вызвавшего — над формой', async () => {
    const w = open()
    await settle()
    expect(items).toHaveBeenCalledWith('cycle-cancel-reason')
    expect(items).toHaveBeenCalledTimes(1)
    expect(w.find('[data-testid="reason-dialog"] [data-testid="impact"]').text())
      .toBe('Открытые задания отменяются')
    w.unmount()
  })

  it('без причины подтвердить нельзя', async () => {
    const w = open()
    await settle()
    expect(confirmButton(w).attributes('disabled')).toBeDefined()
    w.unmount()
  })

  it('причина + комментарий → confirm с payload; окно не закрывается само — запрос делает вызвавший', async () => {
    const got: Payload[] = []
    const w = open((p) => got.push(p))
    await settle()
    await pick(w, REASONS[1]!)
    await w.find('[data-testid="reason-comment"]').setValue('  состав команды изменился  ')
    expect(confirmButton(w).attributes('disabled')).toBeUndefined()
    await confirmButton(w).trigger('click')
    expect(got).toEqual([{ reason: REASONS[1], comment: 'состав команды изменился' }])
    expect(w.props('visible')).toBe(true)
    w.unmount()
  })

  it('повторное открытие — с чистой формой: причина прошлого действия не подставляется', async () => {
    const w = open()
    await settle()
    await pick(w, REASONS[0]!)
    expect(confirmButton(w).attributes('disabled')).toBeUndefined()
    await w.setProps({ visible: false })
    await settle()
    await w.setProps({ visible: true })
    await settle()
    expect(confirmButton(w).attributes('disabled')).toBeDefined()
    w.unmount()
  })
})
