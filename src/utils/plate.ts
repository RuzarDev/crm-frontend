/** Кириллические двойники латиницы АВЕКМНОРСТУХ → латинские, как на сервере (AutoTransitPlates). */
const CYR = 'АВЕКМНОРСТУХ'
const LAT = 'ABEKMHOPCTYX'

/**
 * Госномер как в КЕДЕН (решение владельца 01.12.2026): слитно, латиницей, заглавными — «777 мов-02» → «777MOB02».
 * Совпадает с серверным AutoTransitPlates.Display/Key.
 */
export function normalizePlate(raw: string | null | undefined): string {
  let out = ''
  for (const ch of (raw ?? '').toUpperCase()) {
    if (/\s/.test(ch) || ch === '-') continue
    const i = CYR.indexOf(ch)
    out += i >= 0 ? LAT[i] : ch
  }
  return out
}
