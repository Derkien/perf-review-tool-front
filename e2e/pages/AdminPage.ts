import { Locator, Page } from '@playwright/test'

/**
 * База админ-панели. Разделы открываются прямыми URL-роутами (приёмка 16.11 —
 * рефреш сохраняет раздел): адрес — адрес пункта единого меню (SYSTEM_MENU); кликами
 * по пунктам свёрнутых групп меню POM не ходит — навигацию по меню проверяют
 * navigation-chain, mobile-menu и G14. Все панели разделов живут в DOM одновременно
 * (TabPanel), поэтому файловые инпуты и фильтры скоупятся на tabpanel — слепой
 * селектор ловит соседний раздел.
 */
export class AdminPage {
  readonly page: Page

  constructor(page: Page) {
    this.page = page
  }

  /** Раздел админки по URL-роуту (например '/admin/dictionaries'); hash-режим. */
  async gotoSection(path: string) {
    await this.page.goto(`/#${path}`)
  }

  /** Скоуп на панель вкладки — для инпутов/фильтров, живущих во всех панелях сразу. */
  panel(name: string): Locator {
    return this.page.getByRole('tabpanel', { name })
  }

  /** Диалог подтверждения/предпросмотра (модалки useAppConfirm и импортов). */
  dialog(): Locator {
    return this.page.getByRole('dialog')
  }
}
