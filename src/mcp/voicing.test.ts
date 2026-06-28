import { describe, it, expect } from 'vitest'
import {
  parseChord,
  chordToVoicing,
  evaluateVoicing,
  analyzeProgression,
  describeVoicing,
  OPEN_STRING_MIDI,
  type Voicing,
} from './voicing'

describe('parseChord', () => {
  it('parses root + quality', () => {
    expect(parseChord('Cmaj7')).toMatchObject({ root: 'C', rootPc: 0, quality: 'maj7' })
    expect(parseChord('F#m')).toMatchObject({ root: 'F#', rootPc: 6, quality: 'min' })
    expect(parseChord('Bb7')).toMatchObject({ root: 'Bb', rootPc: 10, quality: 'dom7' })
    expect(parseChord('Gsus4')).toMatchObject({ root: 'G', rootPc: 7, quality: 'sus4' })
    expect(parseChord('A')).toMatchObject({ root: 'A', rootPc: 9, quality: 'maj' })
  })

  it('falls back to major for unknown qualities', () => {
    expect(parseChord('Cwhatever').quality).toBe('maj')
  })
})

describe('chordToVoicing', () => {
  it('produces six strings, low→high', () => {
    expect(chordToVoicing('C', 0)).toHaveLength(6)
  })

  it('is deterministic', () => {
    expect(chordToVoicing('Cmaj7', 0)).toEqual(chordToVoicing('Cmaj7', 0))
    expect(chordToVoicing('F#m', 2)).toEqual(chordToVoicing('F#m', 2))
  })

  it('voices E major as the open E-shape (lowest position)', () => {
    // E major, E-shape at barre fret 0 → E B E G# B E.
    const v = chordToVoicing('E', 0)
    expect(v[0]).toEqual({ fret: 0, finger: undefined })
    // sounding pitches should all belong to the E major triad {E,G#,B} = {4,8,11}
    const triad = new Set([4, 8, 11])
    for (let i = 0; i < 6; i++) {
      const s = v[i]
      if (s) expect(triad.has((OPEN_STRING_MIDI[i] + s.fret) % 12)).toBe(true)
    }
  })

  it('keeps frets within a playable window', () => {
    for (const root of ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']) {
      const v = chordToVoicing(`${root}maj7`, 0)
      for (const s of v) if (s) expect(s.fret).toBeLessThanOrEqual(14)
    }
  })
})

describe('evaluateVoicing', () => {
  it('reports all common tones when nothing moves', () => {
    const v = chordToVoicing('C', 0)
    const a = evaluateVoicing({ voicing: v, previous: v })
    expect(a.totalMovement).toBe(0)
    expect(a.voicesMoved).toBe(0)
    expect(a.smoothness).toBe(100)
    expect(a.awkwardLeaps).toHaveLength(0)
  })

  it('measures semitone movement of a single voice', () => {
    const prev: Voicing = [null, { fret: 3 }, { fret: 2 }, { fret: 0 }, { fret: 1 }, { fret: 0 }]
    const next: Voicing = [null, { fret: 3 }, { fret: 2 }, { fret: 0 }, { fret: 0 }, { fret: 0 }]
    const a = evaluateVoicing({ voicing: next, previous: prev })
    expect(a.totalMovement).toBe(1)
    expect(a.voicesMoved).toBe(1)
    expect(a.commonTones).toBe(4) // strings 1,2,3,5 held; string 4 moved
    expect(a.smoothness).toBe(94)
  })

  it('flags awkward leaps of a fourth or more', () => {
    const prev: Voicing = [{ fret: 0 }, null, null, null, null, null]
    const next: Voicing = [{ fret: 7 }, null, null, null, null, null]
    const a = evaluateVoicing({ voicing: next, previous: prev })
    expect(a.awkwardLeaps).toEqual([{ string: 0, semitones: 7 }])
  })

  it('is deterministic / byte-identical across calls (portability anchor)', () => {
    const prev = chordToVoicing('Cmaj7', 0)
    const next = chordToVoicing('Am7', 0)
    const a = JSON.stringify(evaluateVoicing({ voicing: next, previous: prev }))
    const b = JSON.stringify(evaluateVoicing({ voicing: next, previous: prev }))
    expect(a).toBe(b)
  })
})

describe('analyzeProgression', () => {
  it('analyzes transitions and averages smoothness', () => {
    const p = analyzeProgression({ chords: ['C', 'Am', 'F', 'G'] })
    expect(p.transitions).toHaveLength(3)
    expect(p.averageSmoothness).toBeGreaterThanOrEqual(0)
    expect(p.averageSmoothness).toBeLessThanOrEqual(100)
    expect(p.summary).toContain('C → Am → F → G')
  })

  it('handles a single chord', () => {
    const p = analyzeProgression({ chords: ['C'] })
    expect(p.transitions).toHaveLength(0)
    expect(p.averageSmoothness).toBe(100)
  })
})

describe('describeVoicing (text fallback)', () => {
  it('renders a string-by-string description', () => {
    const text = describeVoicing('Em', chordToVoicing('Em', 0))
    expect(text).toContain('Em voicing')
    expect(text).toMatch(/E:|A:|D:|G:|B:|e:/)
  })
})
