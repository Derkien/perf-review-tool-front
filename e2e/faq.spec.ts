import { expect, test } from '@playwright/test'
import { login, USERS } from './helpers'
import { FaqPage } from './pages/FaqPage'

/**
 * Раздел FAQ (change faq, приказ 22.12 order:87): мини-гайды с поиском и ссылками
 * на разделы; статья — по адресу /faq/<id>; статьи с меткой аудитории видит только
 * адресованная роль (Ф2). Схема механики (К6) — в статье про отмену цикла.
 * Только чтение: раздел ничего не меняет в мире стенда.
 */

test('сотрудник: только свои статьи, поиск, статья по адресу с ссылками разделов', async ({ page }) => {
  const faq = new FaqPage(page)
  await login(page, USERS.employee)
  await faq.goto('/faq')
  await expect(faq.items.first()).toBeVisible()
  // Ф2: админ-статьи (отмена цикла, до-джойн, история) сотруднику не показываются
  await expect(faq.item('Что происходит при отмене цикла')).toHaveCount(0)
  await expect(faq.item('До-джойн')).toHaveCount(0)
  await expect(faq.item('Где смотреть историю сущности')).toHaveCount(0)

  // поиск по заголовку
  await faq.search.fill('пиров')
  await expect(faq.item('Как выбрать пиров и уйти с анкетой на согласование')).toHaveCount(1)
  await expect(faq.item('Анкета и самооценка')).toHaveCount(0)

  // статья — своим адресом; в статье ссылки на разделы (order:87)
  await faq.openArticle('Как выбрать пиров и уйти с анкетой на согласование')
  await expect(page).toHaveURL(/#\/faq\/peers-and-submit$/)
  await expect(faq.article()).toContainText('Обновлено')
  await expect(faq.articleLinks().filter({ hasText: 'Оценки — задания' })).toHaveCount(1)
})

test('админ: админ-статья со схемой механики и возврат к списку', async ({ page }) => {
  const faq = new FaqPage(page)
  await login(page, USERS.admin)
  await faq.goto('/faq')
  await expect(faq.item('Что происходит при отмене цикла')).toBeVisible()

  // К6: механика — схема плюс текст; схема — StateMachineDiagram
  await faq.openArticle('Что происходит при отмене цикла')
  await expect(faq.machine()).toBeVisible()
  await expect(faq.article()).toContainText('отменяются запуски ассесментов и открытые задания')

  // ссылка раздела из статьи ведёт в раздел системы (order:87)
  await faq.articleLinks().filter({ hasText: 'Запуски циклов' }).first().click()
  await expect(page).toHaveURL(/#\/admin\/cycle-launch/)
})
