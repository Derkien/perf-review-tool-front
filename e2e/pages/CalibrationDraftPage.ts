import { expect, Locator, Page } from '@playwright/test'
import { AdminPage } from './AdminPage'

/**
 * Мастер калибровки (/calibration/drafts/:id/:step): «Состав → Параметры →
 * Проверка → Запуск». Черновик открывается на подтверждённом этапе (К.1),
 * автосохранение с индикатором (Ф4), находки проверки — с действиями на
 * месте (К.3), даты с дефолтом и обязательны (К.4).
 */
export class CalibrationDraftPage extends AdminPage {
  readonly wizard: Locator
  readonly saveState: Locator
  readonly employeesTable: Locator
  readonly participantsTable: Locator

  constructor(page: Page) {
    super(page)
    this.wizard = page.getByTestId('calibration-draft-wizard')
    this.saveState = page.getByTestId('draft-save-state')
    this.employeesTable = page.getByTestId('draft-employees')
    this.participantsTable = page.getByTestId('draft-participants')
  }

  /** Открыть черновик: адрес без шага ведёт на подтверждённый этап (К.1). */
  async open(draftId: number, step?: string) {
    await this.gotoSection(`/calibration/drafts/${draftId}${step ? `/${step}` : ''}`)
    await this.wizard.waitFor()
  }

  /** Адрес мастера должен показать подтверждённый этап. */
  async expectOpenedAtStep(step: string) {
    await expect(this.page).toHaveURL(new RegExp(`/drafts/\\d+/${step}`))
  }

  async nextParams() {
    await this.wizard.getByTestId('draft-next-params').click()
    await this.wizard.getByTestId('draft-params').waitFor()
  }

  async nextCheck() {
    await this.wizard.getByTestId('draft-next-check').click()
    await this.wizard.getByTestId('draft-check').waitFor()
  }

  /** Перенос сотрудника в другой бакет (Select в строке состава). После сохранения
   *  таблица перечитывает строки (lazy, 22.12) — открытый список вариантов уходит вместе
   *  со строкой; открытие и выбор повторяются, пока не устоится. */
  async moveEmployee(employeeId: number, bucketTitle: string) {
    const select = this.employeesTable.getByTestId(`draft-emp-bucket-${employeeId}`)
    const option = this.page.getByRole('option', { name: bucketTitle, exact: true })
    await expect(async () => {
      await select.click()
      await option.click({ timeout: 3000 })
    }).toPass({ timeout: 20_000 })
    await expect(this.saveState).toContainText('Сохранено')
  }

  /** Разделение: галочки выбранных → массовый «Перенести в новый бакет» (Т7). */
  async splitIntoNewBucket(rowKeys: string[], expectedTitle: RegExp) {
    for (const key of rowKeys) {
      await this.employeesTable.getByTestId(`draft-employees-check-${key}`).locator('input').check()
    }
    await this.page.getByTestId('draft-split').click()
    await expect(this.employeesTable.getByRole('cell', { name: expectedTitle })).toBeVisible()
    await expect(this.saveState).toContainText('Сохранено')
  }

  /** Вкладка «Участники»: добавить пользователя в бакет. Каталог отдаёт
   *  {user_id, full_name} без почт — поиск в окне по имени, клик по точному
   *  testid кандидата (userId обязателен: имя может быть неуникальным). */
  async addParticipant(bucketTitle: string, search: string, userId: number) {
    await this.wizard.getByTestId('draft-tab-participants').click()
    await this.participantsTable.waitFor()
    await this.page.getByTestId('draft-add-participants').click()
    const dialog = this.page.getByTestId('draft-add-participants-dialog')
    await dialog.waitFor()
    await dialog.getByTestId('draft-add-part-bucket').click()
    await this.page.getByRole('option', { name: bucketTitle, exact: true }).click()
    await dialog.getByTestId('draft-add-part-q').fill(search)
    const addBtn = dialog.getByTestId(`draft-add-part-user-${userId}`)
    await expect(addBtn).toBeVisible()
    await addBtn.click()
    await dialog.getByTestId('draft-add-part-done').click()
    await expect(this.saveState).toContainText('Сохранено')
  }

  /** Шаг «Параметры»: дата и ведущий по бакету (дата дефолтная — правим при
   *  необходимости на минуту раньше, для сценария автооткрытия). Поле PrimeVue
   *  DatePicker с show-time разбирает текст «yy-mm-dd ЧЧ:ММ» (через пробел) и
   *  обновляет модель на вводе; календарь открывается на фокусе и остаётся
   *  открытым — закрывает Escape (как CycleLaunchPage.setDate). */
  async setBucketParams(bucketKey: string, opts: { dateIso?: string; host?: string }) {
    if (opts.dateIso) {
      const input = this.wizard.getByTestId(`draft-params-date-${bucketKey}`).locator('input')
      await input.fill(opts.dateIso)
      await expect(input).toHaveValue(opts.dateIso)
      await input.press('Escape')
      await expect(this.page.locator('.p-datepicker-panel')).toHaveCount(0)
    }
    if (opts.host) {
      const select = this.wizard.getByTestId(`draft-params-host-${bucketKey}`)
      await select.click()
      await this.page.getByRole('option', { name: opts.host }).click()
    }
    await expect(this.saveState).toContainText('Сохранено')
  }

  /** Находка проверки: «Убрать» прямо в строке (К.3) — сотрудники уходят в исключённые. */
  async excludeFromFinding(code: string) {
    await this.wizard.getByTestId(`draft-check-exclude-${code}`).click()
    await expect(this.saveState).toContainText('Сохранено')
  }

  /** «Показать» из находки — «Состав» с фильтром сотрудников (Т5). */
  async expectShowEmployeesGoesToComposition(ids: number[]) {
    await this.wizard.getByTestId('draft-check-show-manager_not_participant').click()
    await expect(this.page).toHaveURL(new RegExp(`emp_ids=${ids.join(',')}`))
    await this.employeesTable.waitFor()
  }

  /** Запуск: кнопка активна без блокеров, подтверждение называет «кого и сколько». */
  async launch() {
    const btn = this.wizard.getByTestId('draft-launch-btn')
    await expect(btn).toBeEnabled()
    await btn.click()
    await this.dialog().getByRole('button', { name: 'Запустить', exact: true }).click()
    await this.wizard.getByTestId('draft-launch-sessions').waitFor()
  }

  /** Ссылки на созданные сессии (ступень «Запуск», К.5). */
  sessionLinks(): Locator {
    return this.wizard.getByTestId('draft-launch-sessions').getByRole('link')
  }

  /** Ссылка на сессию конкретного бакета (title бакета = название сессии);
   *  точное имя — «android» не должен ловить «android · 4» после разделения. */
  sessionLinkByTitle(title: string): Locator {
    return this.sessionLinks().filter({ hasText: new RegExp(`^${title}$`) })
  }

  /** Перечитать «Проверку» после правок: назад по тропе (явное действие) и
   *  снова «К проверке» — мастер перезагружает check черновика. */
  async reloadCheck() {
    await this.wizard.getByTestId('draft-step-params').getByRole('button').click()
    await this.wizard.getByTestId('draft-params').waitFor()
    await this.nextCheck()
  }

  /** «Параметры»: удалить опустевшие бакеты (корзина активна только у пустых). */
  async removeEmptyBuckets(keys: string[]) {
    await this.wizard.getByTestId('draft-step-params').getByRole('button').click()
    await this.wizard.getByTestId('draft-params').waitFor()
    for (const key of keys) {
      const trash = this.wizard.getByTestId(`draft-params-remove-${key}`)
      if (await trash.isEnabled()) await trash.click()
    }
    await expect(this.saveState).toContainText('Сохранено')
  }
}
