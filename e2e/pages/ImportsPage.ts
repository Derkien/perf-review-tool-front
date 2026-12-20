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
  /** таблица «Сотрудник — Событие — Что произойдёт» (вкладка «Кадровые события» обзора) */
  readonly hrEventsTable: Locator
  /** таблица «Подразделение — Руководитель — Источник» (вкладка «Руководители подразделений») */
  readonly unitHeadsSetTable: Locator
  /** плитки-сводки обзора: выбор плитки открывает одну таблицу этого типа */
  readonly changesTable: Locator

  constructor(page: Page) {
    this.page = page
    this.panel = page.locator('[data-testid^="import-panel-"]')
    this.verdict = page.getByTestId('import-verdict')
    this.toDeactivate = page.getByTestId('to-deactivate')
    this.unitHeads = page.getByTestId('unit-heads-preview')
    this.hrPreview = page.getByTestId('hr-preview')
    this.hrEventsTable = page.getByTestId('hr-events-table')
    this.unitHeadsSetTable = page.getByTestId('unit-heads-set-table')
    this.changesTable = page.getByTestId('import-changes-table')
  }

  /** строка таблицы событий по сотруднику (ФИО уникально в мире спека) */
  eventRow(name: string): Locator {
    return this.hrEventsTable.locator('tbody tr').filter({ hasText: name })
  }

  /** плитка-сводка обзора по типу действий (create | update | deactivate | new_units) */
  chip(type: string): Locator {
    return this.page.getByTestId(`changes-chip-${type}`)
  }

  /** вкладка обзора «Руководители подразделений»: при двух и больше группах — клик по
   *  вкладке, при единственной группе вкладок нет и содержание уже на экране */
  async openHeads() {
    const tab = this.page.getByRole('tab', { name: 'Руководители подразделений' })
    if (await tab.count()) await tab.click()
    await this.unitHeads.waitFor()
  }

  /** вкладка обзора «Кадровые события» — как openHeads */
  async openEvents() {
    const tab = this.page.getByRole('tab', { name: 'Кадровые события' })
    if (await tab.count()) await tab.click()
    await this.hrPreview.waitFor()
  }

  /** страница направления (по умолчанию «Кадровая матрица») — тот же единый раздел
   *  импорта с предвыбранным направлением (Н.1) */
  async open(type = 'staff') {
    await this.page.goto(`/#/imports/${type}`)
    await expect(this.page.getByTestId('imports-title')).toBeVisible()
  }

  /** прямая ссылка на страницу пакета: «адрес направления / номер» */
  async openBatch(batchId: number, type = 'staff') {
    await this.page.goto(`/#/imports/${type}/${batchId}`)
    await expect(this.page.getByTestId(`import-panel-${batchId}`)).toBeVisible()
  }

  /** новая проверка файла на странице направления: черновик открывается мастером.
   *  id — из ответа предпросмотра: адрес и панель ждут именно этот черновик (прежде чем
   *  вернуть управление) — прежняя панель ещё на экране и не считается успехом.
   *  Страница направления — ровно этот адрес: адрес страницы пакета
   *  (`/#/imports/<тип>/<id>`) адрес направления «содержит», но загрузка на ней —
   *  замена черновика, а не новая проверка (она — replace()) */
  async preview(typeLabel: string, file: string): Promise<number> {
    const path = TYPE_PATH[typeLabel]
    if (!path) throw new Error(`неизвестное направление импорта: ${typeLabel}`)
    if (!this.page.url().endsWith(`/#/imports/${path}`)) await this.open(path)
    const [response] = await Promise.all([
      this.page.waitForResponse((r) => r.request().method() === 'POST'
        && r.url().includes(`/imports/${path}/preview`)),
      this.upload(file),
    ])
    expect(response.status(), `preview ${file}: ${await response.text()}`).toBe(200)
    const { batch_id } = (await response.json()) as { batch_id: number }
    // проверенный файл открывается на своей странице «адрес направления / номер пакета»
    await expect(this.page).toHaveURL(new RegExp(`/imports/${path}/${batch_id}$`))
    await expect(this.page.getByTestId(`import-panel-${batch_id}`)).toBeVisible()
    await expect(this.verdict).toBeVisible()
    return batch_id
  }

  async upload(file: string) {
    await this.page.locator('[data-testid="import-upload"] input[type="file"]')
      .setInputFiles(file.startsWith('/') ? file : `e2e/fixtures/${file}`)
  }

  /** «Загрузить исправленный файл» — замена открытого черновика через мастера (ступень
   *  «Проверка»): прежний пакет поглощён, открывается страница нового с `replace_of`.
   *  Если мастер стоит дальше «Проверки» (например, на обзоре после неудачного
   *  применения), сперва «К настройкам»/«К проверке» */
  async replace(file: string): Promise<number> {
    // ступню узнаём по видимой кнопке загрузки: сам input[type=file] скрыт всегда
    // (isVisible по нему — ложь и на «Проверке», e2e 20.12: кликали несуществующий «назад»)
    const replaceControl = this.page.getByTestId('import-replace')
    const replaceInput = replaceControl.locator('input[type="file"]')
    if (!(await replaceControl.isVisible())) {
      await this.page.getByTestId('import-review-back').click()
      const settingsBack = this.page.getByTestId('import-settings-back')
      if (await settingsBack.isVisible()) await settingsBack.click()
      await expect(replaceControl).toBeVisible()
    }
    const [response] = await Promise.all([
      this.page.waitForResponse((r) => r.request().method() === 'POST'
        && r.url().includes('/preview') && r.url().includes('replace_of=')),
      replaceInput.setInputFiles(file.startsWith('/') ? file : `e2e/fixtures/${file}`),
    ])
    expect(response.status(), `replace ${file}: ${await response.text()}`).toBe(200)
    const { batch_id } = (await response.json()) as { batch_id: number }
    await expect(this.page).toHaveURL(new RegExp(`/imports/[^/?#]+/${batch_id}$`))
    await expect(this.page.getByTestId(`import-panel-${batch_id}`)).toBeVisible()
    return batch_id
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
   *  страница /imports/<тип>/<id>, журнал и аудит — вкладками на ней). */
  async applyDeactivation(): Promise<number> {
    await this.openApply()
    const sending = this.page.waitForRequest((r) => r.method() === 'POST' && r.url().includes('/apply'))
    await this.page.getByRole('dialog').getByRole('button', { name: 'Деактивировать' }).click()
    // …/api/v1/imports/{id}/apply
    return Number(new URL((await sending).url()).pathname.split('/').reverse()[1])
  }
}
