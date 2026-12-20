import { Download, Locator, Page } from '@playwright/test'
import { AdminPage } from './AdminPage'

/** Вкладка «Справочники»: список с поиском, импорт/экспорт, drill-down значений. */
export class DictionariesPage extends AdminPage {
  readonly listTable: Locator
  readonly searchInput: Locator
  readonly itemsTable: Locator

  constructor(page: Page) {
    super(page)
    this.listTable = page.getByTestId('dict-list-table')
    this.searchInput = page.getByTestId('dict-search-input')
    this.itemsTable = page.getByTestId('dict-items-table')
  }

  async open() {
    await this.gotoSection('/admin/dictionaries')
    await this.listTable.waitFor()
  }

  listRow(name: string): Locator {
    return this.listTable.getByRole('row').filter({ hasText: name })
  }

  itemRow(name: string): Locator {
    return this.itemsTable.getByRole('row').filter({ hasText: name })
  }

  async search(query: string) {
    await this.searchInput.fill(query)
  }

  async exportAll(): Promise<Download> {
    const download = this.page.waitForEvent('download')
    await this.page.getByTestId('dict-export-btn').click()
    return download
  }

  async exportOne(): Promise<Download> {
    const download = this.page.waitForEvent('download')
    await this.page.getByTestId('dict-export-one-btn').click()
    return download
  }

  /** Выбрать файл импорта — дифф-предпросмотр открывается сам (панель скоупится на вкладку). */
  async importFile(file: string) {
    await this.panel('Справочники').locator('input[type="file"]').setInputFiles(file)
    await this.dialog().waitFor()
  }

  /** Rerun-детект по тексту итогового Message («Без изменений: …» с двоеточием). */
  async isRerun(): Promise<boolean> {
    return (await this.dialog().getByText('Без изменений:').count()) > 0
  }

  diffAdded(nth: number): Locator {
    return this.dialog().getByTestId('dict-diff-added').nth(nth)
  }

  async applyImport() {
    const toasts = this.page.getByText(/Справочники обновлены/)
    const shown = await toasts.count()  // тост прежнего импорта мог ещё не уйти
    await this.dialog().getByRole('button', { name: 'Применить импорт' }).click()
    // новый тост встаёт после прежних: ждём именно его, а не «любой видим»
    await toasts.nth(shown).waitFor()
  }

  async cancelImport() {
    await this.dialog().getByRole('button', { name: 'Отмена' }).click()
  }

  async openDictionary(slug: string) {
    await this.page.getByTestId(`dict-open-${slug}`).click()
    // выбор справочника живёт в адресе (/admin/dictionaries/<слаг>)
    await this.page.waitForURL(new RegExp(`/admin/dictionaries/${slug}`))
  }

  /** к списку — родительская крошка каркаса «Справочники» (стрелки возврата сняты,
   *  openspec ui-rules-guard) */
  async back() {
    await this.page.getByTestId('crumb-1').click()
    await this.listTable.waitFor()
  }
}
