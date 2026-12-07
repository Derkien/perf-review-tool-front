import { Locator, Page } from '@playwright/test'

/**
 * Экран «Импорт данных»: кадровая матрица с деактивацией отсутствующих —
 * предпросмотр называет их поимённо, применение идёт модалкой с объектом действия.
 */
export class ImportsPage {
  readonly page: Page
  /** строка предпросмотра «кого заденет деактивация» (тип «Кадровая матрица») */
  readonly toDeactivate: Locator

  constructor(page: Page) {
    this.page = page
    this.toDeactivate = page.getByTestId('to-deactivate')
  }

  async open() {
    await this.page.goto('/#/imports')
    await this.page.getByRole('heading', { name: 'Импорт данных' }).waitFor()
  }

  /** Тип «Кадровая матрица» → файл → предпросмотр (строка «кого заденет» — ассертит спек). */
  async previewStaff(file: string) {
    await this.page.locator('.upload-row .p-select').click()
    await this.page.getByRole('option', { name: 'Кадровая матрица' }).click()
    await this.page.locator('input[type="file"]').setInputFiles(`e2e/fixtures/${file}`)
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
}
