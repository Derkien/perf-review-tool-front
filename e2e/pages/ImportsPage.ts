import { expect, type Locator, type Page } from '@playwright/test'

/**
 * «Импорт данных» (change external-hr-events, доработка 20.12): хаб направлений → страница
 * направления (загрузка, черновики, пакеты) → мастер пакета: Проверка → Настройки → Что
 * изменится → Применение → Результат. Пакет применяется только целиком и только после
 * подтверждения — модалка-барьер с обзора последствий.
 */
/** подпись направления → адрес страницы направления */
const TYPE_PATH: Record<string, string> = {
  'Кадровая матрица': 'staff', 'Справочник должностей АМТ': 'amt', 'Светофор': 'traffic',
  'Эффективность': 'efficiency', 'История оценок': 'history', 'Матрицы компетенций': 'competency',
}

export class ImportsPage {
  readonly page: Page
  /** открытый пакет — мастер (панель с testid import-panel-N) */
  readonly panel: Locator
  /** приговор проверки — одно предложение над ступенями мастера */
  readonly verdict: Locator
  /** строка «кого заденет деактивация» (тип «Кадровая матрица», ступень «Настройки») */
  readonly toDeactivate: Locator
  /** блок последствий для руководителей подразделений (change org-unit-heads) —
   *  есть только когда пакет что-то меняет или что-то не вывелось */
  readonly unitHeads: Locator
  /** блок «Кадровые события» обзора: что пакет сделает по каждому месту, где стоит
   *  сотрудник; события деактивации — только при включённой настройке деактивации */
  readonly hrPreview: Locator

  constructor(page: Page) {
    this.page = page
    this.panel = page.locator('[data-testid^="import-panel-"]')
    this.verdict = page.getByTestId('import-verdict')
    this.toDeactivate = page.getByTestId('to-deactivate')
    this.unitHeads = page.getByTestId('unit-heads-preview')
    this.hrPreview = page.getByTestId('hr-preview')
  }

  /** страница направления (по умолчанию «Кадровая матрица») */
  async open(type = 'staff') {
    await this.page.goto(`/#/imports/${type}`)
    await expect(this.page.getByTestId('import-direction-title')).toBeVisible()
  }

  /** файл → проверка: черновик открывается мастером. id — из ответа предпросмотра:
   *  адрес и панель ждут именно этот черновик (прежде чем вернуть управление) —
   *  прежняя панель ещё на экране и не считается успехом */
  async preview(typeLabel: string, file: string): Promise<number> {
    const path = TYPE_PATH[typeLabel]
    if (!path) throw new Error(`неизвестное направление импорта: ${typeLabel}`)
    if (!this.page.url().includes(`/#/imports/${path}`)) await this.open(path)
    const [response] = await Promise.all([
      this.page.waitForResponse((r) => r.request().method() === 'POST'
        && r.url().includes(`/imports/${path}/preview`)),
      this.upload(file),
    ])
    expect(response.status(), `preview ${file}: ${await response.text()}`).toBe(200)
    const { batch_id } = (await response.json()) as { batch_id: number }
    await expect(this.page).toHaveURL(new RegExp(`draft=${batch_id}\\b`))
    await expect(this.page.getByTestId(`import-panel-${batch_id}`)).toBeVisible()
    await expect(this.verdict).toBeVisible()
    return batch_id
  }

  async upload(file: string) {
    await this.page.locator('[data-testid="import-upload"] input[type="file"]')
      .setInputFiles(file.startsWith('/') ? file : `e2e/fixtures/${file}`)
  }

  /** ступень «Настройки» подтверждена — мастер на обзоре последствий («Применить» на экране);
   *  у неготового пакета и у направлений без настроек ступени нет — ничего не делает */
  async toReview() {
    const confirm = this.page.getByTestId('import-settings-confirm')
    if (await confirm.isVisible()) {
      const saving = this.page.waitForRequest((r) => r.method() === 'PATCH' && r.url().includes('/settings'))
      await confirm.click()
      await saving
    }
    if (await this.page.getByTestId('import-apply').isVisible()) return
    await expect(this.page.getByTestId('import-apply')).toBeVisible()
  }

  /** «Кадровая матрица» → файл → мастер на обзоре последствий (руководителей подразделений
   *  и кадровые события — ассертит спек) */
  async previewStaff(file: string): Promise<number> {
    const id = await this.preview('Кадровая матрица', file)
    await this.toReview()
    return id
  }

  /** прежнее имя: обзор последствий — ступень мастера (для готового пакета) */
  async openImpact() {
    await this.toReview()
  }

  /** включить «Деактивировать отсутствующих»: настройка живёт на ступени «Настройки» —
   *  вернуться к ней, отметить, подтвердить; мастер снова на обзоре */
  async enableDeactivation() {
    const back = this.page.getByTestId('import-review-back')
    if (await back.isVisible()) await back.click()
    await this.page.locator('#deactivate-missing').check()
    await this.toReview()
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
    // …/api/v1/imports/{id}/apply
    return Number(new URL((await sending).url()).pathname.split('/').reverse()[1])
  }
}
