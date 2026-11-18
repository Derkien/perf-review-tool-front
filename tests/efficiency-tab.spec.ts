import { describe, expect, it, config } from 'vitest'
import { mount } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import EfficiencyTab from '../src/components/EfficiencyTab.vue'

config.global.plugins = [[PrimeVue, { theme: { preset: Aura } }]]
config.global.config.warnHandler = () => undefined
config.global.stubs = { teleport: true }

const card = { id: 1, efficiency: [], traffic: [] } as any

describe('EfficiencyTab — подвкладка светофора и ручная простановка', () => {
  it('без права traffic: только «Эффективность», подвкладки и кнопки «Внести» нет', () => {
    const w = mount(EfficiencyTab, {
      props: { card, perms: { traffic: false }, effLabels: {} },
    })
    expect(w.text()).not.toContain('Светофор')
    expect(w.text()).not.toContain('Внести')
  })

  it('с правом traffic: обе подвкладки, кнопки «Внести» нет (ручная простановка выпилена)', () => {
    const w = mount(EfficiencyTab, {
      props: { card, perms: { traffic: true }, effLabels: {} },
    })
    expect(w.text()).toContain('Светофор')
    expect(w.text()).not.toContain('Внести')
  })
})
