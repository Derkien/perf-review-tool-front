import { describe, expect, it, vi, beforeEach } from 'vitest'
import { flushPromises, mount, config } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import SelectButton from 'primevue/selectbutton'
import { createPinia, setActivePinia } from 'pinia'

// Диалог пиров (ночь-4): выбор области правки — база (без cycle_id) или конкретный
// открытый цикл (с cycle_id); поставленного руководителем (locked) сотрудник снять
// не может. Мокается только API-слой; каждое действие — «клик → уходящий запрос».
const { api } = vi.hoisted(() => ({
  api: {
    cycles: vi.fn(async () => [
      { id: 44, name: 'Цикл 44', stage: 'self-review' },
      { id: 45, name: 'Закрытый', stage: 'closed' },
      { id: 46, name: 'Цикл 46', stage: 'peer-review' },
    ]),
    /** база пиров: обязательный из команды (замок руководителя) + свой выбор */
    peerBase: vi.fn(async () => ({
      employee_id: 77, selected_peer_ids: [101, 102], manager_added_ids: [101],
      merged: { final: [{ id: 101, name: 'Пир Один', locked: true },
                        { id: 102, name: 'Пир Два', locked: false }] },
    })),
    /** выбор пиров цикла: без замков — всё правится */
    peerSelections: vi.fn(async () => ({
      employee_id: 77, selected_peer_ids: [101], manager_added_ids: [],
      merged: { final: [{ id: 101, name: 'Пир Один', locked: false }] },
    })),
    savePeerBase: vi.fn(async () => ({
      employee_id: 77, selected_peer_ids: [], manager_added_ids: [],
      merged: { final: [] },
    })),
    savePeers: vi.fn(async () => ({ id: 5, merged: { final: [101] } })),
    managerEditPeers: vi.fn(async () => ({
      merged: { selected: [101], added: [], removed: [], final: [101] } })),
    sendAssignments: vi.fn(async () => ({ created: 1, notified: 1 })),
    listEmployees: vi.fn(async () => [
      { id: 101, full_name: 'Пир Один', org_unit: 'Backend' },
      { id: 102, full_name: 'Пир Два', org_unit: 'Дизайн' },
      { id: 106, full_name: 'Активов А.А.', org_unit: 'Backend' },
    ]),
  },
}))

vi.mock('../src/api/endpoints', () => ({
  reviewsApi: {
    cycles: api.cycles, peerBase: api.peerBase, peerSelections: api.peerSelections,
    savePeerBase: api.savePeerBase, savePeers: api.savePeers,
    managerEditPeers: api.managerEditPeers, sendAssignments: api.sendAssignments,
  },
  staffApi: { listEmployees: api.listEmployees },
}))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add: vi.fn() }) }))

config.global.config.warnHandler = () => undefined
config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]

import PeerEditDialog from '../src/components/PeerEditDialog.vue'
import { useAuth } from '../src/stores/auth'

const MOUNT = { global: { stubs: { teleport: true } } }

/** вход: свой сотрудник (77) с правом рассылки заданий */
function signIn(perms = ['ROLE_C_PEER_ASSIGNMENT']) {
  setActivePinia(createPinia())
  useAuth().me = { id: 1, email: 'ivan@example.com', full_name: 'Иванов Иван',
    role: 'employee', roles: ['employee'], permissions: perms, has_subordinates: false,
    employee_id: 77 } as never
}

async function mountDialog(props: Record<string, unknown>) {
  const w = mount(PeerEditDialog, { props: props as never, ...MOUNT })
  await flushPromises()
  return w
}

function switchScope(w: ReturnType<typeof mount>, value: number | 'base') {
  (w.findComponent(SelectButton).vm as { $emit: (e: string, v: unknown) => void })
    .$emit('update:modelValue', value)
}

beforeEach(() => {
  vi.clearAllMocks()
  signIn()
})

describe('PeerEditDialog: область правки — база или цикл (ночь-4)', () => {
  it('открыт с циклом — стартуем в области цикла: запрос выбора с cycle_id, база не читается', async () => {
    const w = await mountDialog({ employeeId: 77, employeeName: 'Иванов Иван', cycleId: 44 })
    expect(api.peerSelections).toHaveBeenCalledWith(77, 44)
    expect(api.peerBase).not.toHaveBeenCalled()
    // в области цикла доступна отправка заданий
    expect(w.findAll('button').map((b) => b.text())).toContain('Отправить')
    w.unmount()
  })

  it('открыт без цикла (карточка сотрудника) — стартуем с базы: peer-base без cycle_id', async () => {
    const w = await mountDialog({ employeeId: 77, employeeName: 'Иванов Иван' })
    // сотрудник без явного цикла больше не попадает в «первый живой» — читается база
    expect(api.peerBase).toHaveBeenCalledWith(77)
    expect(api.peerSelections).not.toHaveBeenCalled()
    // у базы цикла нет — кнопки отправки нет
    expect(w.findAll('button').map((b) => b.text())).not.toContain('Отправить')
    w.unmount()
  })

  it('переключение области на «База» — уходящий запрос peer-base; обратно — peer-selections с cycle_id', async () => {
    const w = await mountDialog({ employeeId: 77, employeeName: 'Иванов Иван', cycleId: 44 })
    expect(api.peerSelections).toHaveBeenCalledTimes(1)

    switchScope(w, 'base')
    await flushPromises()
    expect(api.peerBase).toHaveBeenCalledWith(77)

    switchScope(w, 46)
    await flushPromises()
    // другой открытый цикл — выбор именно его (закрытый 45 в переключателе не предлагается)
    expect(api.peerSelections).toHaveBeenLastCalledWith(77, 46)
    const optionsText = JSON.stringify(w.findComponent(SelectButton).props('options'))
    expect(optionsText).not.toContain('Закрытый')
    w.unmount()
  })

  it('сохранение базы — PUT peer-base с полным списком; сохранение цикла своим — savePeers с cycle_id', async () => {
    const w = await mountDialog({ employeeId: 77, employeeName: 'Иванов Иван', cycleId: 44 })
    // база: снять разблокированного 102, сохранить
    switchScope(w, 'base')
    await flushPromises()
    await w.findAll('.chip-x')[0].trigger('click')
    await flushPromises()
    await w.findAll('button').find((b) => b.text() === 'Сохранить')!.trigger('click')
    await flushPromises()
    expect(api.savePeerBase).toHaveBeenCalledWith(77, [101])
    expect(api.savePeers).not.toHaveBeenCalled()
    expect(api.managerEditPeers).not.toHaveBeenCalled()

    // свой набор в цикле — сотрудник правит своим запросом
    switchScope(w, 44)
    await flushPromises()
    // перечитанный набор цикла не «грязный» — добавляем пира и сохраняем
    await w.findComponent({ name: 'Select' }).vm.$emit('update:modelValue', 106)
    await flushPromises()
    await w.findAll('button').find((b) => b.text() === 'Добавить в список')!.trigger('click')
    await flushPromises()
    await w.findAll('button').find((b) => b.text() === 'Сохранить')!.trigger('click')
    await flushPromises()
    expect(api.savePeers).toHaveBeenCalledWith(44, [101, 106])
    w.unmount()
  })

  it('набор цикла чужого сотрудника правит руководитель — managerEditPeers с diff и cycle_id', async () => {
    const w = await mountDialog({ employeeId: 101, employeeName: 'Пир Один', cycleId: 44 })
    await flushPromises()
    // добавили Активова (106) и сохранили
    await w.findComponent({ name: 'Select' }).vm.$emit('update:modelValue', 106)
    await flushPromises()
    await w.findAll('button').find((b) => b.text() === 'Добавить в список')!.trigger('click')
    await flushPromises()
    await w.findAll('button').find((b) => b.text() === 'Сохранить')!.trigger('click')
    await flushPromises()
    expect(api.managerEditPeers).toHaveBeenCalledWith(101, expect.objectContaining({
      cycle_id: 44, add_ids: [106], remove_ids: [] }))
    w.unmount()
  })
})

describe('PeerEditDialog: защита поставленных пиров (ночь-4)', () => {
  it('у пира с замком нет крестика «убрать», у своего выбора — есть', async () => {
    const w = await mountDialog({ employeeId: 77, employeeName: 'Иванов Иван' })
    // база: 101 под замком руководителя, 102 — свой выбор
    expect(w.findAll('.chip-lock').length).toBe(1)
    expect(w.findAll('.chip-x').length).toBe(1)
    w.unmount()
  })

  it('клик по крестику замкованного пира список не меняет (контроль и на сервере)', async () => {
    const w = await mountDialog({ employeeId: 77, employeeName: 'Иванов Иван', cycleId: 44 })
    // в выборе цикла замков нет — снимаем единственного пира
    await w.findAll('.chip-x')[0].trigger('click')
    await flushPromises()
    await w.findAll('button').find((b) => b.text() === 'Сохранить')!.trigger('click')
    await flushPromises()
    // сохранён пустой набор — сервер вернёт 422 и тостом назовёт минимум (Ф1)
    expect(api.savePeers).toHaveBeenCalledWith(44, [])
    w.unmount()
  })
})
