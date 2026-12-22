import { describe, expect, it } from 'vitest'
import { homeForAuth, trailFor } from '../src/layouts/breadcrumbs'

/**
 * Тропа страницы по адресу (openspec ui-rules-guard «Хлебные крошки — на каждой
 * странице»): «Perf Review» → раздел → страница; таблицы разделов — routeTitles и
 * adminMenu. Последняя крошка — название страницы без ссылки (нет подписи —
 * «Карточка»); стартовая страница пользователя тропы не имеет (это решает каркас).
 * Крошка-ссылка ведёт только на пункт меню (Н6): разделы вне меню (/my-review — Н9,
 * /notifications и /errors — приказ 22.12, order:9–11) крошкой называются, но без ссылки.
 */

const can = (p: string) => p === 'ROLE_R_DASHBOARD'
const HOME = homeForAuth(can)
const ANON_HOME = homeForAuth(() => false)

it('homeForAuth: с правом дашборда — дашборд, без — хаб «Оценки» (Н9: «Моё ревью» — не пункт меню)', () => {
  expect(HOME).toBe('/dashboard')
  expect(ANON_HOME).toBe('/assessments')
})

describe('trailFor: разделы вне админки', () => {
  it('страница раздела меню: «Perf Review › <раздел>», раздел — ссылка на базу', () => {
    for (const [path, title] of [
      ['/staff', 'Сотрудники'], ['/imports', 'Импорт данных'],
      ['/assessments', 'Оценки'],
      // реестр «Анкеты цикла» (change self-review-acceptance) — верхний уровень,
      // раздел меню «Цикл ревью»: крошка — пункт меню (Н6)
      ['/self-reviews', 'Анкеты цикла'],
    ] as const) {
      const trail = trailFor(path, HOME, null)
      expect(trail, path).toHaveLength(2)
      expect(trail[0]).toEqual({ label: 'Perf Review', to: HOME })
      expect(trail[1]!.label).toBe(title)
      expect(trail[1]!.to).toBe(path)
    }
  })

  it('[приказ 22.12, order:9–11] раздел вне меню — крошка называет страницу без ссылки: крошка-ссылка ведёт только в меню (Н6, исключения для G14: /errors, /notifications)', () => {
    for (const [path, title] of [
      ['/notifications', 'Уведомления'], ['/errors', 'Журнал ошибок'],
      // «Моё ревью» — не пункт меню (Н9), но страница живёт диплинками из заданий:
      // заголовок страницы и крошки сохранены (заказчик 21.12)
      ['/my-review', 'Моё ревью'],
    ] as const) {
      const trail = trailFor(path, HOME, null)
      expect(trail, path).toHaveLength(2)
      expect(trail[0]).toEqual({ label: 'Perf Review', to: HOME })
      expect(trail[1]!.label).toBe(title)
      expect(trail[1]!.to, path).toBeUndefined()
    }
  })

  it('первая крошка ведёт на стартовую страницу пользователя, а не всегда на дашборд', () => {
    const trail = trailFor('/errors', ANON_HOME, null)
    expect(trail[0]!.to).toBe('/assessments')
  })

  it('страница сущности: «… › <раздел> › <подпись>», подпись — не ссылка', () => {
    expect(trailFor('/staff/17', HOME, 'Иванов Иван')).toEqual([
      { label: 'Perf Review', to: HOME }, { label: 'Сотрудники', to: '/staff' },
      { label: 'Иванов Иван' }])
    expect(trailFor('/calibration/5', HOME, 'Сессия 20.12')).toHaveLength(3)
    // подписи ещё нет (данные грузятся) — «Карточка»
    expect(trailFor('/staff/17', HOME, null)[2]!.label).toBe('Карточка')
  })

  it('страница направления импорта: «Perf Review › Импорт данных › <направление>»', () => {
    expect(trailFor('/imports/staff', HOME, 'Кадровая матрица')).toEqual([
      { label: 'Perf Review', to: HOME }, { label: 'Импорт данных', to: '/imports' },
      { label: 'Кадровая матрица' }])
  })

  it('страница пакета импорта: «Perf Review › Импорт данных › <пакет>» — раздел, пункт меню, затем подпись (Н4)', () => {
    expect(trailFor('/imports/staff/12', HOME, 'Черновик #12')).toEqual([
      { label: 'Perf Review', to: HOME }, { label: 'Импорт данных', to: '/imports' },
      { label: 'Черновик #12' }])
    // подписи нет — «Карточка»
    expect(trailFor('/imports/traffic/7', HOME, null)[2]!.label).toBe('Карточка')
  })
})

describe('trailFor: админка', () => {
  it('страница раздела — названием раздела (SECTION_LABELS): /admin/positions → «Должности»', () => {
    expect(trailFor('/admin/positions', HOME, null)).toEqual([
      { label: 'Perf Review', to: HOME }, { label: 'Должности', to: '/admin/positions' }])
    expect(trailFor('/admin/audit', HOME, null)[1]!.label).toBe('Аудит изменений')
  })

  it('карточка сущности и мастер — третьей крошкой с подписью страницы', () => {
    expect(trailFor('/admin/positions/12', HOME, 'Ведущий разработчик')).toEqual([
      { label: 'Perf Review', to: HOME }, { label: 'Должности', to: '/admin/positions' },
      { label: 'Ведущий разработчик' }])
    // мастер запуска (…/new) — страница сущности; подпись ставит LaunchWizardView
    expect(trailFor('/admin/reassessment/new', HOME, 'Черновик #7')).toHaveLength(3)
    // карточка без подписи — «Карточка»
    expect(trailFor('/admin/schemas/3', HOME, null)[2]!.label).toBe('Карточка')
  })
})

it('неизвестный адрес — только корень; фильтры и хвосты пути в тропу не попадают', () => {
  expect(trailFor('/nowhere', HOME, null)).toEqual([{ label: 'Perf Review', to: HOME }])
  // страница внутри раздела остаётся страницей сущности, что бы ни было в хвосте
  expect(trailFor('/admin/positions/12/extra', HOME, null)).toHaveLength(3)
})
