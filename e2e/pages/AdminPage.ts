import { Locator, Page } from '@playwright/test'

/**
 * База админ-панели. Разделы открываются прямыми URL-роутами (приёмка 16.11 —
 * рефреш сохраняет раздел); пункты разделов — в боковом меню группами (16.12:
 * группы раскрыты, свернуть — клик в заголовок группы). Все панели разделов живут
 * в DOM одновременно (TabPanel), поэтому файловые инпуты и фильтры скоупятся
 * на tabpanel — слепой селектор ловит соседний раздел.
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

  /** пункт раздела в боковом меню админки (группа должна быть раскрыта) */
  tab(name: string): Locator {
    return this.page.getByRole('treeitem', { name, exact: true })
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
