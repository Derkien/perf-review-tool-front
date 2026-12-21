/** Тип пакета импорта — человекочитаемо: источник пакета в списках админки
 *  («Входящие изменения», change external-hr-events). */
export const IMPORT_TYPE_LABELS: Record<string, string> = {
  staff: 'Кадровая матрица', amt: 'АМТ-справочник', 'amt-bands': 'Вилки АМТ', traffic: 'Светофор',
  efficiency: 'Эффективность', history: 'История ревью', competency: 'Матрица компетенций',
  'competency-schema': 'Шаблон схемы', 'ai-answers': 'Ответы AI',
}

export const importTypeLabel = (type: string): string => IMPORT_TYPE_LABELS[type] ?? type
