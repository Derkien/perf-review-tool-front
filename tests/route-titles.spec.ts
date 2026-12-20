import { describe, expect, it } from 'vitest'
import { adminBackLabel, MENU_GROUPS, SECTION_BACK_LABELS, SECTION_LABELS } from '../src/layouts/adminMenu'
import { backLabelForPath, titleForPath } from '../src/layouts/routeTitles'

/**
 * Названия разделов по адресу — подписи «назад» админки и заголовки вкладки
 * (openspec ui-rules-guard «Кнопка „назад“ называет место, куда ведёт»):
 * карточки сущностей отвечают своим разделом, неизвестный адрес — null.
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
 * Подписи возврата для целей внутри админки (ui-rules-guard: «Назад» возвращает и в
 * другой раздел админки — журнал уведомлений → карточка пакета): дательный падеж
 * задаётся явно — «К » + название его не даёт («К журнал уведомлений»).
 */
describe('adminBackLabel: подпись цели внутри админки', () => {
  it('адрес раздела и страница в нём — подписью раздела; вне админки — null', () => {
    expect(adminBackLabel('/admin/notifications')).toBe('К журналу уведомлений')
    expect(adminBackLabel('/admin/incoming/12?tab=audit')).toBe('К пакетам импорта')
    expect(adminBackLabel('/admin/state-machines/session')).toBe('К схемам переходов')
    expect(adminBackLabel('/notifications')).toBeNull()
    expect(adminBackLabel('/admin')).toBeNull()
  })

  it('у каждого раздела админки — своя подпись в дательном падеже', () => {
    const keys = MENU_GROUPS.flatMap((g) => g.sections.map((s) => s.key))
    expect(keys.length).toBeGreaterThan(20)
    for (const key of keys) {
      const label = SECTION_BACK_LABELS[key]
      expect(label, `раздел «${key}»`).toBeTruthy()
      // падеж задан вручную: подпись — «К » + слово в дательном (не совпадает с названием)
      expect(label, `раздел «${key}»`).toMatch(/^К [а-яё]/)
      expect(label, `раздел «${key}»: подпись всех разделов`).not.toBe(`К ${SECTION_LABELS[key]}`)
    }
  })
})
