import { expect, type Locator, type Page } from '@playwright/test'

/**
 * Экран «Импорт данных» — quality gate (change external-hr-events, доработка 20.12):
 * выбранный файл проверяется и открывается черновиком (что распознано, что будет
 * пропущено, что изменит применение); применяет его кнопка «Применить» — всегда через
 * модалку подтверждения (проверочный барьер).
 */
export class ImportsPage {
  readonly page: Page
  /** приговор проверки — одно предложение над вкладками черновика */
  readonly verdict: Locator
  /** строка «кого заденет деактивация» (тип «Кадровая матрица», вкладка «Что изменится») */
  readonly toDeactivate: Locator
  /** блок последствий для руководителей подразделений (change org-unit-heads) —
   *  есть только когда пакет что-то меняет или что-то не вывелось */
  readonly unitHeads: Locator
  /** блок «Кадровые события» черновика: что пакет сделает по каждому месту, где стоит
   *  сотрудник; события деактивации — только с включённым флагом деактивации отсутствующих */
  readonly hrPreview: Locator

  constructor(page: Page) {
    this.page = page
    this.verdict = page.getByTestId('import-verdict')
    this.toDeactivate = page.getByTestId('to-deactivate')
    this.unitHeads = page.getByTestId('unit-heads-preview')
    this.hrPreview = page.getByTestId('hr-preview')
  }

  async open() {
    await this.page.goto('/#/imports')
    await this.page.getByRole('heading', { name: 'Импорт данных' }).waitFor()
  }

  /** тип → файл: файл проверяется сразу, черновик открывается (id — из адреса ?draft=N) */
  async preview(type: string, file: string): Promise<number> {
    await this.page.locator('.upload-row .p-select').click()
    await this.page.getByRole('option', { name: type }).click()
    await this.page.locator('.upload-row input[type="file"]')
      .setInputFiles(file.startsWith('/') ? file : `e2e/fixtures/${file}`)
    await this.page.locator('[data-testid^="import-panel-"]').waitFor()
    await expect(this.page.getByTestId('import-verdict')).toBeVisible()
    const id = new URL(this.page.url()).hash.split('draft=')[1] ?? ''
    return Number(id)
  }

  /** «Кадровая матрица» → файл → черновик на вкладке «Что изменится» (строку «кого заденет»,
   *  руководителей подразделений и кадровые события — ассертит спек) */
  async previewStaff(file: string): Promise<number> {
    const id = await this.preview('Кадровая матрица', file)
    await this.openImpact()
    return id
  }

  async openImpact() {
    const tab = this.page.getByRole('tab', { name: 'Что изменится' })
    if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click()
  }

  async enableDeactivation() {
    await this.page.locator('#deactivate-missing').check()
  }

  /** «Применить» — всегда модалка-барьер (проверочный барьер ручного импорта) */
  async openApply() {
    await this.page.getByTestId('import-apply').click()
    await this.page.getByRole('dialog').waitFor()
  }

  /** «Применить» без деактивации: подтверждение «Применить» шлёт применение; возвращает запрос */
  async apply() {
    await this.openApply()
    const sending = this.page.waitForRequest((r) => r.method() === 'POST' && r.url().includes('/apply'))
    await this.page.getByRole('dialog').getByRole('button', { name: 'Применить', exact: true }).click()
    return sending
  }

  /** «Применить» с деактивацией — модалка называет объект действия, подтверждение
   *  «Деактивировать» шлёт применение; возвращает id пакета (карточка пакета —
   *  /admin/incoming/:id, change external-hr-events). */
  async applyDeactivation(): Promise<number> {
    await this.openApply()
    const sending = this.page.waitForRequest((r) => r.method() === 'POST' && r.url().includes('/apply'))
    await this.page.getByRole('dialog').getByRole('button', { name: 'Деактивировать' }).click()
    // …/api/v1/imports/{id}/apply?deactivate_missing=true
    return Number(new URL((await sending).url()).pathname.split('/').reverse()[1])
  }
}
