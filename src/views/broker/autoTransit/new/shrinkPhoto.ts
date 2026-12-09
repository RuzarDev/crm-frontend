// Сжатие фото перед загрузкой (аудит 09.12.2026, сценарий КПП на границе): снимок телефона 4–12 МБ на слабой связи грузится
// минутами, а повтор начинается с нуля. Фото уменьшается до 2560 px по длинной стороне (распознаванию хватает: Zircon AI
// сам ужимает страницу до 1600 px) и пересохраняется JPEG 0,85. PDF, HEIC и небольшие файлы не трогаются; любой сбой —
// файл уходит как есть.

export const SHRINK_MIN_BYTES = 1_200_000
export const SHRINK_MAX_SIDE = 2560
const QUALITY = 0.85
const TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

/** Размер после вписывания в max по длинной стороне (без увеличения). */
export function fitSize(width: number, height: number, max = SHRINK_MAX_SIDE): { width: number; height: number } {
  const side = Math.max(width, height)
  if (!(side > max)) return { width, height }
  const k = max / side
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) }
}

export const shrinkable = (f: File): boolean => TYPES.has(f.type) && f.size > SHRINK_MIN_BYTES

/** Имя с расширением .jpg (PNG и WebP пересохраняются в JPEG). */
export const jpegName = (name: string): string => (/\.jpe?g$/i.test(name) ? name : name.replace(/\.[^.]+$/, '') + '.jpg')

export async function shrinkPhoto(file: File): Promise<File> {
  if (!shrinkable(file) || typeof createImageBitmap !== 'function') return file
  let bitmap: ImageBitmap | null = null
  try {
    // Поворот по EXIF применяется к пикселям: в пересохранённом JPEG метки ориентации нет.
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const { width, height } = fitSize(bitmap.width, bitmap.height)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    ctx.drawImage(bitmap, 0, 0, width, height)
    const blob = await new Promise<Blob | null>((res) => { canvas.toBlob(res, 'image/jpeg', QUALITY) })
    // Не стало заметно меньше — оригинал лучше (без повторного сжатия).
    if (!blob || blob.size > file.size * 0.9) return file
    return new File([blob], jpegName(file.name), { type: 'image/jpeg', lastModified: file.lastModified })
  } catch {
    return file
  } finally {
    bitmap?.close()
  }
}
