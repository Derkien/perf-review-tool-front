import { Locator, Page } from '@playwright/test'
import { AdminPage } from './AdminPage'

/** Раздел «Уведомления» админки (change notifications-admin-registry): каталог видов
 *  (переключатель — с подтверждением) и реестр уведомлений всех пользователей. */
export class NotificationsAdminPage extends AdminPage {
  readonly kinds: Locator
  readonly registry: Locator
  /** панель календаря периода (PrimeVue DatePicker рендерит её в body) */
  readonly calendar: Locator

  constructor(page: Page) {
    super(page)
    this.kinds = page.getByTestId('notification-kinds')
    this.registry = page.getByTestId('notifications')
    this.calendar = page.locator('.p-datepicker-panel')
  }

  async open() {
    await this.gotoSection('/admin/notifications')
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
