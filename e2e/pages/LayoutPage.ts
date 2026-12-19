import { Locator, Page } from '@playwright/test'

/**
 * Каркас приложения на узком экране (openspec: adaptive-layout): кнопка «Меню»
 * в шапке, выдвижная панель-колонка, затемнение; выбор пункта ведёт в раздел
 * и закрывает панель.
 */
export class LayoutPage {
  readonly page: Page
  readonly menuToggle: Locator
  readonly overlay: Locator
  readonly sidebar: Locator

  constructor(page: Page) {
    this.page = page
    this.menuToggle = page.getByTestId('menu-toggle')
    this.overlay = page.getByTestId('menu-overlay')
    this.sidebar = page.locator('aside.sidebar')
  }

  /** панель выдвинута? (модификатор open у колонки) */
  async menuVisible(): Promise<boolean> {
    const cls = (await this.sidebar.getAttribute('class')) ?? ''
    return cls.includes('open')
  }

  async openMenu() {
    await this.menuToggle.click()
    await this.page.locator('aside.sidebar.open').waitFor()
  }

  /** закрыть панель кликом по затемнению — точка правее панели (230 px): центр
   *  затемнения на телефоне 390 px накрыт открытой панелью */
  async closeMenu() {
    const box = await this.overlay.boundingBox()
    await this.overlay.click({ position: { x: (box?.width ?? 390) - 40, y: 400 } })
    await this.page.locator('aside.sidebar.open').waitFor({ state: 'detached' })
  }

  /** перейти по маршруту (hash-режим) */
  async goto(path: string) {
    await this.page.goto(`/#${path}`)
  }
}
