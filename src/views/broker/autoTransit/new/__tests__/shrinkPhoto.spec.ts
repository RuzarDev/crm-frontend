import { afterEach, describe, expect, it, vi } from 'vitest'
import { SHRINK_MIN_BYTES, fitSize, jpegName, shrinkPhoto, shrinkable } from '../shrinkPhoto'

const file = (name: string, type: string, size: number) => new File([new Uint8Array(size)], name, { type })

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('shrinkPhoto: сжатие фото перед загрузкой (аудит 09.12)', () => {
  it('размер вписывается в 2560 по длинной стороне без увеличения', () => {
    expect(fitSize(5712, 4284)).toEqual({ width: 2560, height: 1920 })
    expect(fitSize(3000, 4000)).toEqual({ width: 1920, height: 2560 })
    expect(fitSize(1200, 800)).toEqual({ width: 1200, height: 800 })
  })

  it('сжимаются только крупные JPEG/PNG/WebP; PDF, HEIC и мелкие — нет', () => {
    expect(shrinkable(file('a.jpg', 'image/jpeg', SHRINK_MIN_BYTES + 1))).toBe(true)
    expect(shrinkable(file('a.png', 'image/png', SHRINK_MIN_BYTES + 1))).toBe(true)
    expect(shrinkable(file('a.jpg', 'image/jpeg', 1000))).toBe(false)
    expect(shrinkable(file('a.pdf', 'application/pdf', SHRINK_MIN_BYTES * 5))).toBe(false)
    expect(shrinkable(file('a.heic', 'image/heic', SHRINK_MIN_BYTES * 5))).toBe(false)
    expect(jpegName('IMG_1.PNG')).toBe('IMG_1.jpg')
    expect(jpegName('IMG_1.JPG')).toBe('IMG_1.JPG')
  })

  it('браузер без createImageBitmap или сбой декодирования — файл уходит как есть', async () => {
    const big = file('a.jpg', 'image/jpeg', SHRINK_MIN_BYTES + 1)
    vi.stubGlobal('createImageBitmap', undefined)
    expect(await shrinkPhoto(big)).toBe(big)
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('decode')))
    expect(await shrinkPhoto(big)).toBe(big)
  })

  it('крупное фото уменьшается и пересохраняется в JPEG; не стало меньше — остаётся оригинал', async () => {
    const big = file('IMG_2.png', 'image/png', SHRINK_MIN_BYTES * 4)
    const close = vi.fn()
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 5712, height: 4284, close }))
    const drawImage = vi.fn()
    let out = new Blob([new Uint8Array(300_000)], { type: 'image/jpeg' })
    const canvas = { width: 0, height: 0, getContext: () => ({ drawImage }), toBlob: (cb: (b: Blob | null) => void) => cb(out) }
    vi.spyOn(document, 'createElement').mockReturnValue(canvas as unknown as HTMLElement)

    const small = await shrinkPhoto(big)
    expect(small).not.toBe(big)
    expect([small.name, small.type, small.size]).toEqual(['IMG_2.jpg', 'image/jpeg', 300_000])
    expect([canvas.width, canvas.height]).toEqual([2560, 1920])
    expect(close).toHaveBeenCalled()

    out = new Blob([new Uint8Array(big.size)], { type: 'image/jpeg' })
    expect(await shrinkPhoto(big)).toBe(big)
  })
})
