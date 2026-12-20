import { Locator, Page } from '@playwright/test'

/**
 * Каркас приложения (openspec: adaptive-layout, ui-rules-guard): хлебные крошки над
 * содержимым («Perf Review › … › страница», клик по родителю — возврат по цепочке
 * входа), «Назад» в колонке админки (выход одним кликом); на узком экране — кнопка
 * «Меню», выдвижная панель-колонка, затемнение; выбор пункта ведёт в раздел
 * и закрывает панель.
 */
export class LayoutPage {
  readonly page: Page
  readonly menuToggle: Locator
  readonly overlay: Locator
  readonly sidebar: Locator
  /** тропа страницы целиком (nav[data-testid="breadcrumbs"]) */
  readonly crumbs: Locator
  /** «Назад» в колонке админки */
  readonly adminBack: Locator

  constructor(page: Page) {
    this.page = page
    this.menuToggle = page.getByTestId('menu-toggle')
    this.overlay = page.getByTestId('menu-overlay')
    this.sidebar = page.locator('aside.sidebar')
    this.crumbs = page.getByTestId('breadcrumbs')
    this.adminBack = page.getByTestId('admin-back')
  }

  /** крошка по индексу тропы (0 — «Perf Review», последняя — текущая страница) */
  crumb(i: number): Locator {
    return this.page.getByTestId(`crumb-${i}`)
  }

  /** сколько крошек на тропе */
  async crumbCount(): Promise<number> {
    return this.page.locator('[data-testid^="crumb-"]').count()
  }

  /** клик по родительской крошке (предпоследней) — возврат к списку по цепочке входа */
  async goBackToParent() {
    const count = await this.crumbCount()
    await this.crumb(count - 2).click()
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
