import { describe, expect, it } from 'vitest'
import { MENU_GROUPS, SECTION_LABELS } from '../src/layouts/adminMenu'
import { titleForPath } from '../src/layouts/routeTitles'

/**
 * Названия разделов по адресу — заголовок вкладки браузера и тропа крошек
 * (openspec ui-rules-guard). Подписи «назад» убраны вместе с админ-зоной:
 * возврат — крошкой-родителя (change ui-rules-guard, Н1–Н3).
 */
describe('routeTitles: раздел по адресу', () => {
  it('раздел — названием, страница внутри него — тем же разделом', () => {
    expect(titleForPath('/notifications')).toBe('Уведомления')
    expect(titleForPath('/errors')).toBe('Журнал ошибок')
    expect(titleForPath('/imports')).toBe('Импорт данных')
    expect(titleForPath('/dashboard')).toBe('Дашборд цикла')
  })

  it('карточка сущности — названием своего раздела', () => {
    expect(titleForPath('/staff')).toBe('Сотрудники')
    expect(titleForPath('/staff/17')).toBe('Сотрудники')
    expect(titleForPath('/calibration')).toBe('Калибровки')
    expect(titleForPath('/calibration/5')).toBe('Калибровки')
  })

  it('все разделы общего меню покрыты; чужой путь и админка — null', () => {
    for (const path of ['/my-review', '/assessments', '/questionnaires', '/decisions', '/nominations']) {
      expect(titleForPath(path), path).not.toBeNull()
    }
    // другой раздел с тем же началом пути — не «свой»
    expect(titleForPath('/staffother')).toBeNull()
    // админка подписывается разделами админки, не отсюда
    expect(titleForPath('/admin/audit')).toBeNull()
    // /staffing не должен матчиться на /staff
    expect(titleForPath('/staffing')).toBeNull()
  })
})

/**
 * У каждого раздела админки — название (SECTION_LABELS): им называются крошки
 * «Perf Review › <раздел> › …», заголовок страницы и пункт единого меню.
 */
describe('SECTION_LABELS: название каждого раздела админки', () => {
  it('все разделы меню названы', () => {
    const keys = MENU_GROUPS.flatMap((g) => g.sections.map((s) => s.key))
    expect(keys.length).toBeGreaterThan(20)
    for (const key of keys) {
      expect(SECTION_LABELS[key], `раздел «${key}»`).toBeTruthy()
    }
  })
})
