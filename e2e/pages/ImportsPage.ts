import { Locator, Page } from '@playwright/test'

/**
 * Экран «Импорт данных»: кадровая матрица с деактивацией отсутствующих —
 * предпросмотр называет их поимённо, применение идёт модалкой с объектом действия.
 */
export class ImportsPage {
  readonly page: Page
  /** строка предпросмотра «кого заденет деактивация» (тип «Кадровая матрица») */
  readonly toDeactivate: Locator
  /** блок последствий для руководителей подразделений (change org-unit-heads) —
   *  есть только когда пакет что-то меняет или что-то не вывелось */
  readonly unitHeads: Locator
  /** блок «Кадровые события» предпросмотра (change external-hr-events): что пакет
   *  сделает по каждому месту, где стоит сотрудник; события деактивации — только
   *  с включённым флагом деактивации отсутствующих */
  readonly hrPreview: Locator

  constructor(page: Page) {
    this.page = page
    this.toDeactivate = page.getByTestId('to-deactivate')
    this.unitHeads = page.getByTestId('unit-heads-preview')
    this.hrPreview = page.getByTestId('hr-preview')
  }

  async open() {
    await this.page.goto('/#/imports')
    await this.page.getByRole('heading', { name: 'Импорт данных' }).waitFor()
  }

  /** Тип «Кадровая матрица» → файл → предпросмотр (строка «кого заденет» — ассертит спек).
   *  file — имя фикстуры e2e/fixtures либо абсолютный путь (книга вне репо). */
  async previewStaff(file: string) {
    await this.page.locator('.upload-row .p-select').click()
    await this.page.getByRole('option', { name: 'Кадровая матрица' }).click()
    await this.page.locator('input[type="file"]').setInputFiles(file.startsWith('/') ? file : `e2e/fixtures/${file}`)
    await this.page.getByRole('button', { name: 'Предпросмотр' }).click()
    await this.page.locator('.preview').waitFor()
  }

  async enableDeactivation() {
    await this.page.locator('#deactivate-missing').check()
  }

  /** «Применить» — открывает модалку подтверждения деактивации (текст ассертит спек). */
  async openApply() {
    await this.page.getByRole('button', { name: 'Применить' }).click()
    await this.page.getByRole('dialog').waitFor()
  }

  /** «Применить» без деактивации — модалки нет; возвращает запрос применения. */
  async apply() {
    const sending = this.page.waitForRequest((r) => r.method() === 'POST' && r.url().includes('/apply'))
    await this.page.getByRole('button', { name: 'Применить' }).click()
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
