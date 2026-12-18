import { describe, expect, it } from 'vitest'
import { fitLine, lineForBar, pagesOf, parseLines, sheetPath, type SheetLine } from './sheetstrip'

const line = (page: number, y: number, firstBar: number, lastBar: number): SheetLine => ({ page, x: 0, y, w: 1000, h: 100, firstBar, lastBar })

describe('parseLines', () => {
  it('keeps well-formed lines and drops the rest', () => {
    const ok = line(1, 10, 1, 4)
    expect(parseLines([ok, { ...ok, page: 0 }, { ...ok, w: 0 }, { ...ok, lastBar: 0 }, { ...ok, y: 1.5 }, null, 'x'])).toEqual([ok])
  })
  it('is empty for anything but an array', () => {
    expect(parseLines(undefined)).toEqual([])
    expect(parseLines({ page: 1 })).toEqual([])
  })
})

describe('lineForBar / pagesOf', () => {
  const lines = [line(1, 10, 1, 4), line(1, 200, 5, 8), line(2, 10, 9, 12)]
  it('finds the line holding a bar', () => {
    expect(lineForBar(lines, 1)).toBe(lines[0])
    expect(lineForBar(lines, 8)).toBe(lines[1])
    expect(lineForBar(lines, 9)).toBe(lines[2])
    expect(lineForBar(lines, 13)).toBeUndefined()
  })
  it('lists each page once, in order', () => {
    expect(pagesOf([lines[2], ...lines])).toEqual([1, 2])
  })
})

describe('fitLine', () => {
  it('scales the line box to the strip width and moves it to the top left', () => {
    expect(fitLine({ x: 100, y: 400, w: 1000, h: 100 }, 500, 1, { x: 0, y: 0 })).toEqual({ scale: 0.5, x: -50, y: -200, height: 50 })
  })
  it('zooms and pans on top of that, keeping the strip height', () => {
    expect(fitLine({ x: 100, y: 400, w: 1000, h: 100 }, 500, 2, { x: 10, y: -5 })).toEqual({ scale: 1, x: -90, y: -405, height: 50 })
  })
})

it('sheetPath escapes the song id', () => {
  expect(sheetPath('a b', 'page-1.png')).toBe('sheets/a%20b/page-1.png')
})
