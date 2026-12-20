import { describe, expect, it } from 'vitest'
import { MENU_GROUPS, SECTION_LABELS } from '../src/layouts/adminMenu'
import { backLabelForPath, titleForPath } from '../src/layouts/routeTitles'

/**
 * Названия разделов по адресу — подпись «назад» админки, заголовок вкладки и тропа
 * крошек (openspec ui-rules-guard «„Назад“ в админке — выход в приложение одним
 * кликом»): подпись называет место вне админки, куда ведёт кнопка.
 */
describe('routeTitles: раздел по адресу', () => {
  it('раздел — названием, страница внутри него — тем же разделом', () => {
    expect(titleForPath('/notifications')).toBe('Уведомления')
    expect(backLabelForPath('/notifications')).toBe('К уведомлениям')
    expect(titleForPath('/errors')).toBe('Журнал ошибок')
    expect(backLabelForPath('/errors')).toBe('К журналу ошибок')
    expect(titleForPath('/imports')).toBe('Импорт данных')
    expect(backLabelForPath('/imports')).toBe('К импорту данных')
    expect(titleForPath('/dashboard')).toBe('Дашборд цикла')
    expect(backLabelForPath('/dashboard')).toBe('На дашборд')
  })

  it('карточка сущности — названием своего раздела', () => {
    expect(titleForPath('/staff')).toBe('Сотрудники')
    expect(titleForPath('/staff/17')).toBe('Сотрудники')
    expect(backLabelForPath('/staff/17?session=3')).toBe('К сотрудникам')
    expect(titleForPath('/calibration')).toBe('Калибровки')
    expect(titleForPath('/calibration/5')).toBe('Калибровки')
    expect(backLabelForPath('/calibration/5')).toBe('К калибровкам')
  })

  it('все разделы общего меню покрыты; чужой путь и админка — null', () => {
    for (const path of ['/my-review', '/assessments', '/decisions', '/nominations']) {
      expect(titleForPath(path), path).not.toBeNull()
    }
    // «Моё ревью» — стартовая только для сотрудников; для администратора «Назад» из
    // админки туда подписан местом, а не дашбордом
    expect(backLabelForPath('/my-review')).toBe('К моему ревью')
    // другой раздел с тем же началом пути — не «свой»
    expect(titleForPath('/staffother')).toBeNull()
    expect(backLabelForPath('/staffother')).toBeNull()
    // админка подписывается разделами админки, не отсюда
    expect(titleForPath('/admin/incoming')).toBeNull()
    // /staffing не должен матчиться на /staff
    expect(backLabelForPath('/staffing')).toBeNull()
  })
})

/**
 * У каждого раздела админки — название (SECTION_LABELS): им называются крошки
 * «Perf Review › <раздел> › …» и заголовок страницы.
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

