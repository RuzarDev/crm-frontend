import apiClient from './client'

// Слежение за редакциями актов «Әділет» (07.12.2026): сервер раз в сутки сверяет дату «с изменениями на»;
// новее разобранной — уведомление и строка сверху списка со сносками «что изменено».

export interface LegalActWatch {
  id: number
  docCode: string
  title: string
  note: string | null
  adiletUrl: string
  /** «ГГГГ-ММ-ДД» */
  editionDate: string | null
  reviewedEditionDate: string | null
  reviewedAtUtc: string | null
  reviewedBy: string | null
  hasUnreviewedEdition: boolean
  changeNotes: string[]
  changedAtUtc: string | null
  checkedAtUtc: string | null
  lastError: string | null
  isActive: boolean
  /** Первая удачная проверка прошла; editionDate пуста — у акта нет изменений. */
  baselined: boolean
}

const base = '/ref/legal-watch'
export const legalWatchApi = {
  list: () => apiClient.get<LegalActWatch[]>(base),
  add: (docCode: string, note?: string) => apiClient.post<LegalActWatch>(base, { docCode, note: note || null }),
  setActive: (id: number, isActive: boolean) => apiClient.patch<LegalActWatch>(`${base}/${id}`, { isActive }),
  remove: (id: number) => apiClient.delete(`${base}/${id}`),
  reviewed: (id: number) => apiClient.post<LegalActWatch>(`${base}/${id}/reviewed`),
  check: (id: number) => apiClient.post<LegalActWatch>(`${base}/${id}/check`),
  checkAll: () => apiClient.post<{ changed: number }>(`${base}/check`),
}

/** «ГГГГ-ММ-ДД» или момент UTC → «дд.мм.гггг»; пусто — «—». */
export const ruDate = (s: string | null | undefined): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s ?? '')
  return m ? `${m[3]}.${m[2]}.${m[1]}` : '—'
}
