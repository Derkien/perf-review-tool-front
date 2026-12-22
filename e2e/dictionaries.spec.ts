import { test, expect } from '@playwright/test'
import { login, USERS, apiAuth } from './helpers'
import { DictionariesPage } from './pages/DictionariesPage'
import { SchemasPage } from './pages/SchemasPage'

/**
 * Сценарий change competency-dictionaries (6.1 + приёмка 12.11) — workflow заказчика
 * через nginx e2e-стенда (scripts/e2e.sh): выгрузка справочников → импорт (новая
 * категория + пункт) → апсерт нового справочника файлом → импорт схемы с ними проходит
 * → импорт схемы с опечаткой
 * блокируется персистентной модалкой с файлом ошибок. Плюс новый UX справочников:
 * список → drill-down значений с поиском, слаги значений, выгрузка одного справочника.
 * Перезапускаемость: справочники только растут — повторный прогон видит «без изменений»
 * и сверяет, что значения на месте; черновик схемы заменяется, в конце удаляем его
 * через API (2 e2e-значения справочника остаются в БД навсегда — удаления нет).
 */
test.describe.serial('Справочники: workflow справочники-до-схем', () => {
  test('список → импорт → апсерт нового справочника → схема проходит → опечатка блокируется модалкой', async ({ page }) => {
    await login(page, USERS.admin)
    const dicts = new DictionariesPage(page)
    const schemas = new SchemasPage(page)

    await dicts.open()
    // рефреш сохраняет раздел (единое правило навигации)
    await page.reload()
    await expect(dicts.listTable).toBeVisible()
    // пункт меню подсвечен (крошки и меню — одно дерево, Н6); активная группа раскрыта
    await expect(page.getByRole('treeitem', { name: 'Справочники', exact: true }))
      .toHaveClass(/is-current/)

    // 1. раздел = список справочников (слаг, название, счётчик, бейдж «в коде»)
    await expect(dicts.listRow('Грейды')).toBeVisible()
    await expect(dicts.listTable).toContainText('в коде')
    // словари нашей ставки (приказ 21.12: «специалитет — это отдельный словарь.
    // Great — это отдельный словарь. Appointment — это отдельный словарь»):
    // зарегистрированы в коде, сеются значениями существующих ставок
    await expect(dicts.listRow('Специализация')).toBeVisible()
    await expect(dicts.listRow('Технология')).toBeVisible()
    // поиск по справочникам: названию и слагу
    await dicts.search('competency-item')
    await expect(dicts.listRow('Пункты компетенций')).toBeVisible()
    await dicts.search('')
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/dictionaries/01-section.png', fullPage: true })

    // 2. выгрузка всех справочников (клик → скачивание xlsx)
    expect((await dicts.exportAll()).suggestedFilename()).toBe('dictionaries.xlsx')

    // 3. импорт справочников: новая категория + пункт
    await dicts.importFile('e2e/fixtures/dictionaries-e2e.xlsx')
    if (!(await dicts.isRerun())) {
      await expect(dicts.diffAdded(0)).toContainText('E2E Инфраструктура')
      await expect(dicts.diffAdded(1)).toContainText('E2E Docker')
      await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/dictionaries/02-diff-preview.png' })
      await dicts.applyImport()
    } else {
      await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/dictionaries/02-diff-no-changes.png' })
      await dicts.cancelImport()
    }

    // 3b. апсерт: файл с НОВЫМ справочником целиком (лист = слаг справочника)
    await dicts.importFile('e2e/fixtures/new-dictionary-e2e.xlsx')
    if (!(await dicts.isRerun())) {
      await expect(page.getByRole('dialog').getByText('НОВЫЙ справочник')).toBeVisible()
      await expect(page.getByRole('dialog')).toContainText('e2e-timezones')
      await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/dictionaries/03b-upsert-new-dict.png' })
      await dicts.applyImport()
    } else {
      await dicts.cancelImport()
    }
    // новый справочник в списке: строк больше страницы AppTable (справочники причин
    // волны R4) — как пользователь, ищем поиском; строка справочника — первая
    await dicts.search('e2e-timezones')
    await expect(dicts.listRow('e2e-timezones').first()).toBeVisible()
    await dicts.search('')

    // 4. drill-down значений справочника: новая связка видна, слаги заполнены.
    // 28 пунктов — пагинация AppTable из коробки (страница 1 = 20): ищем поиском.
    await dicts.openDictionary('competency-item')
    await dicts.search('e2e-docker')
    await expect(dicts.itemRow('E2E Docker')).toBeVisible()
    // слаг значения сгенерирован автотранслитом (python-slugify)
    await expect(dicts.itemsTable).toContainText('e2e-docker')
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/dictionaries/03-item-in-dict.png', fullPage: true })
    await dicts.search('')

    // 5. выгрузка одного справочника — источник диффа
    expect((await dicts.exportOne()).suggestedFilename()).toBe('dictionary-competency-item.xlsx')
    await dicts.back()

    // 6. импорт схемы с новыми значениями — проходит (workflow словари-до-схем);
    // раздел — по адресу пункта меню (единое правило навигации, не клик по свёрнутой группе)
    await dicts.gotoSection('/admin/schemas')
    await schemas.importSchema('e2e/fixtures/schema-dictionaries-e2e.xlsx')
    // в сид-мире пара (hard, backend) новая; после прошлых прогонов — «без изменений»
    // (микс пар) или identical целиком — черновика нет, только закрыть (приказ 22.12)
    await expect(page.getByRole('dialog')).toContainText('backend')
    if (await schemas.isIdentical()) {
      await schemas.closeIdentical()
    } else if (!(await schemas.isUnchanged())) {
      await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/dictionaries/04-schema-preview.png' })
      await schemas.apply()
    } else {
      await schemas.cancel()
    }

    // 7. опечатка пункта блокирует файл: персистентная модалка ошибок + файл ошибок
    await schemas.importSchema('e2e/fixtures/schema-dictionaries-typo-e2e.xlsx')
    const errorsDialog = page.getByTestId('import-errors-dialog')
    await expect(errorsDialog).toBeVisible()
    await expect(errorsDialog).toContainText('файл не принят целиком')
    await expect(errorsDialog.getByTestId('import-errors-table')).toContainText('справочнике пунктов')
    await expect(errorsDialog.getByTestId('import-errors-download')).toBeVisible()
    await page.screenshot({ animations: 'disabled', path: 'e2e/screenshots/dictionaries/05-typo-blocked.png', fullPage: true })
    await errorsDialog.getByTestId('import-errors-close').click()

    // самоподчистка: удалить e2e-черновик — только если в нём наш пункт (заказчик
    // может держать свой черновик hard/backend в живой БД — его не трогаем)
    const req = page.request
    const list = await (await req.get('/api/v1/competencies/schemas', { headers: apiAuth() })).json()
    const group = (list.groups as { type_code: string; specialty: string; versions:
      { id: number; status: string }[] }[]).find((g) => g.type_code === 'hard'
        && g.specialty === 'backend')
    for (const v of group?.versions.filter((x) => x.status === 'draft') || []) {
      const items = await (await req.get(
        `/api/v1/competencies/matrices/${v.id}/items`, { headers: apiAuth() })).json()
      if ((items as { name: string }[]).some((it) => it.name === 'E2E Docker')) {
        const del = await req.delete(`/api/v1/competencies/schemas/${v.id}`,
                                    { headers: apiAuth() })
        expect(del.status(), 'удаление e2e-черновика').toBe(200)
      }
    }
  })
})
