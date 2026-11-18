import { Locator, Page } from '@playwright/test'

/**
 * База админ-панели. Разделы открываются прямыми URL-роутами (приёмка 16.11 —
 * рефреш сохраняет раздел); вкладки внутри — по имени. Все панели вкладок живут
 * в DOM одновременно (TabPanel), поэтому файловые инпуты и фильтры скоупятся
 * на tabpanel — слепой селектор ловит соседнюю вкладку.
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

  tab(name: string): Locator {
    return this.page.getByRole('tab', { name })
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
