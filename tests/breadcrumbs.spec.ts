import { describe, expect, it } from 'vitest'
import { homeForAuth, trailFor } from '../src/layouts/breadcrumbs'

/**
 * Тропа страницы по адресу (openspec ui-rules-guard «Хлебные крошки — на каждой
 * странице»): «Perf Review» → раздел → страница; таблицы разделов — routeTitles и
 * adminMenu. Последняя крошка — название страницы без ссылки (нет подписи —
 * «Карточка»); стартовая страница пользователя тропы не имеет (это решает каркас).
 */

const can = (p: string) => p === 'ROLE_R_DASHBOARD'
const HOME = homeForAuth(can)
const ANON_HOME = homeForAuth(() => false)

it('homeForAuth: с правом дашборда — дашборд, без — «Моё ревью»', () => {
  expect(HOME).toBe('/dashboard')
  expect(ANON_HOME).toBe('/my-review')
})

describe('trailFor: разделы вне админки', () => {
  it('страница раздела: «Perf Review › <раздел>», раздел — ссылка на базу', () => {
    for (const [path, title] of [
      ['/errors', 'Журнал ошибок'], ['/notifications', 'Уведомления'],
      ['/staff', 'Сотрудники'], ['/imports', 'Импорт данных'],
      ['/my-review', 'Моё ревью'], ['/assessments', 'Оценки'],
    ] as const) {
      const trail = trailFor(path, HOME, null)
      expect(trail, path).toHaveLength(2)
      expect(trail[0]).toEqual({ label: 'Perf Review', to: HOME })
      expect(trail[1]!.label).toBe(title)
      expect(trail[1]!.to).toBe(path)
    }
  })

  it('первая крошка ведёт на стартовую страницу пользователя, а не всегда на дашборд', () => {
    const trail = trailFor('/errors', ANON_HOME, null)
    expect(trail[0]!.to).toBe('/my-review')
  })

  it('страница сущности: «… › <раздел> › <подпись>», подпись — не ссылка', () => {
    expect(trailFor('/staff/17', HOME, 'Иванов Иван')).toEqual([
      { label: 'Perf Review', to: HOME }, { label: 'Сотрудники', to: '/staff' },
      { label: 'Иванов Иван' }])
    expect(trailFor('/calibration/5', HOME, 'Сессия 20.12')).toHaveLength(3)
    // подписи ещё нет (данные грузятся) — «Карточка»
    expect(trailFor('/staff/17', HOME, null)[2]!.label).toBe('Карточка')
  })
})

describe('trailFor: админка', () => {
  it('страница раздела — названием раздела (SECTION_LABELS): /admin/positions → «Должности»', () => {
    expect(trailFor('/admin/positions', HOME, null)).toEqual([
      { label: 'Perf Review', to: HOME }, { label: 'Должности', to: '/admin/positions' }])
    expect(trailFor('/admin/incoming', HOME, null)[1]!.label).toBe('Пакеты импорта')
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
  expect(trailFor('/admin/incoming/12/extra', HOME, null)).toHaveLength(3)
})
