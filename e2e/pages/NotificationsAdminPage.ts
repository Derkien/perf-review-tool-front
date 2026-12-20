import { Locator, Page } from '@playwright/test'
import { AdminPage } from './AdminPage'

/** Разделы группы «Уведомления» (change notifications-admin-registry; один раздел —
 *  одна таблица, заказчик 20.12): «Журнал уведомлений» — реестр уведомлений всех
 *  пользователей; «Виды уведомлений» — каталог видов (переключатель — с подтверждением). */
export class NotificationsAdminPage extends AdminPage {
  readonly kinds: Locator
  readonly registry: Locator
  /** панель календаря периода (PrimeVue DatePicker рендерит её в body) */
  readonly calendar: Locator

  constructor(page: Page) {
    super(page)
    // вкладки админки не перемонтируются: ушедшая панель остаётся в DOM скрытой —
    // локаторы берут видимую
    this.kinds = page.locator('[data-testid="notification-kinds"]:visible')
    this.registry = page.locator('[data-testid="notifications"]:visible')
    this.calendar = page.locator('.p-datepicker-panel')
  }

  /** «Журнал уведомлений» — реестр */
  async open() {
    await this.gotoSection('/admin/notifications')
    await this.registry.waitFor()
  }

  /** «Виды уведомлений» — каталог */
  async openKinds() {
    await this.gotoSection('/admin/notification-kinds')
    await this.kinds.waitFor()
  }

  /** строка вида — по коду (код — второй строкой в колонке «Вид») */
  kindRow(code: string): Locator {
    return this.kinds.locator('tbody tr').filter({ hasText: code })
  }

  /** переключатель вида: состояние — у скрытого инпута PrimeVue ToggleSwitch (role=switch) */
  kindSwitch(code: string): Locator {
    return this.kinds.getByTestId(`kind-toggle-${code}`).getByRole('switch')
  }

  /** диалог подтверждения переключения — по заголовку */
  confirm(header: string): Locator {
    return this.dialog().filter({ hasText: header })
  }

  /** фильтр реестра «Вид» — названием вида из каталога */
  async filterKind(title: string) {
    await this.registry.getByTestId('filter-notification-kind').click()
    await this.page.getByRole('option', { name: title, exact: true }).click()
  }

  async filterRecipient(name: string) {
    await this.registry.getByTestId('filter-recipient').click()
    await this.page.getByRole('option', { name, exact: true }).click()
  }

  /** календарь периода: открытое поле → панель на экране */
  async openPeriod() {
    await this.registry.getByTestId('filter-period').click()
    await this.calendar.waitFor()
  }

  /** день месяца в открытой панели (включённая ячейка — span внутри td) */
  day(n: number): Locator {
    return this.calendar.locator(
      'td[data-pc-section="daycell"] span[data-pc-section="day"][aria-disabled="false"]',
      { hasText: new RegExp(`^${n}$`) })
  }

  /** предыдущий месяц в открытой панели */
  async prevMonth() {
    await this.calendar.locator('.p-datepicker-prev-button').click()
  }

  async nextMonth() {
    await this.calendar.locator('.p-datepicker-next-button').click()
  }
}
