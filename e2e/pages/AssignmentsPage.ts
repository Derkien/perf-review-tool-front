import { expect, Locator, Page } from '@playwright/test'
import { pickReasonPreset, setStatuses } from '../helpers'
import { AdminPage } from './AdminPage'

/**
 * Вкладка «Задания»: реестр всех заданий. Фильтры — по колонкам таблицы (тип,
 * статус, исполнитель, объект, запуск списками, поиск), срок — плашкой «Просрочено · N»;
 * сортировка — серверная по заголовкам; строка одного задания открывается ссылкой
 * ?assignment_id=N (из заданий сессии) с чипом-снятием (tables-unified-format).
 */
export class AssignmentsPage extends AdminPage {
  readonly scope: Locator
  readonly table: Locator
  readonly guide: Locator
  readonly chip: Locator
  readonly chipClear: Locator
  readonly filterAssignee: Locator
  readonly filterSubject: Locator
  readonly filterLaunch: Locator
  readonly filterOverdue: Locator

  constructor(page: Page) {
    super(page)
    this.scope = this.panel('Задания')
    this.table = this.scope.getByTestId('assignments-table')
    this.guide = page.getByTestId('assignment-guide')
    this.chip = this.scope.getByTestId('filter-assignment-chip')
    this.chipClear = this.scope.getByTestId('filter-assignment-clear')
    this.filterAssignee = this.scope.getByTestId('filter-assignee')
    this.filterSubject = this.scope.getByTestId('filter-subject')
    this.filterLaunch = this.scope.getByTestId('filter-launch')
    this.filterOverdue = this.scope.getByTestId('filter-overdue')
  }

  async open() {
    // единое правило навигации: раздел — по адресу пункта меню (SYSTEM_MENU); кликами
    // по пунктам свёрнутых групп меню ходить нельзя — навигацию проверяют navigation-chain,
    // mobile-menu и G14
    await this.gotoSection('/admin/assignments')
    await this.table.waitFor()
  }

  /** Реестр на строке одного задания — ссылкой из заданий сессии. */
  async openAssignment(assignmentId: number) {
    await this.gotoSection(`/admin/assignments?assignment_id=${assignmentId}`)
    await this.chip.waitFor()
  }

  /** Все статусы (Т12): по умолчанию в поле «Статус» выбраны только открытые —
   *  спекам с выполненным/отменённым заданием — сюда. */
  async showAllStatuses() {
    await setStatuses(this.page, this.scope.getByTestId('filter-status'), [], '/admin/assignments')
  }

  /** Фильтр статуса скоупится на вкладку: filter-status есть и в «Логе рассылки».
   *  Поле множественное: остаётся ровно выбранный статус. Выбор ждёт перезагрузку
   *  списка: до ответа в таблице ещё строки прежнего состава (Т12: список открывается
   *  на открытых статусах) — первая строка до и после не одна и та же. */
  async selectStatus(name: string) {
    const res = await setStatuses(this.page, this.scope.getByTestId('filter-status'), [name],
      '/admin/assignments')
    expect(res, `список под статусом «${name}»`).not.toBeNull()
  }

  /** Фильтр списком (PrimeVue Select с поиском): исполнитель / объект / запуск. */
  async pick(filter: Locator, label: string | RegExp) {
    await filter.click()
    await this.page.getByRole('option', { name: label }).click()
  }

  /** Заголовок колонки реестра (сортировка — кликом). */
  header(title: string): Locator {
    return this.table.locator('th').filter({ hasText: title }).first()
  }

  rowCancel(): Locator {
    return this.page.locator('[data-testid="row-cancel"]').first()
  }

  /** Выбор причины в окне отмены/принудительного закрытия (ReasonDialog, Ф6):
   *  пресет из справочника — confirm неактивен без выбора. */
  async pickReason(preset: string) {
    await pickReasonPreset(this.page, preset)
  }

  /** «Переходы» первой строки реестра — история задания окном переходов (testid несёт id). */
  firstRowTransitions(): Locator {
    return this.table.locator('[data-testid^="assignment-transitions-link-"]').first()
  }

  /** Кнопки принудительного закрытия по строкам сотрудника — по одной на
   *  незакрытую схему (change assessment-launch-linkage: действие строки
   *  реестра вместо кнопок в карточке запуска). */
  forceCloseBtns(subject: string): Locator {
    return this.table.getByRole('row').filter({ hasText: subject })
      .getByTestId('row-force-close')
  }
}
