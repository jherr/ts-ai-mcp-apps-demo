/**
 * Pure music model for the Fretboard Voicing Explorer.
 *
 * EVERYTHING in this file is pure and deterministic — no host state, no clock,
 * no randomness. `evaluateVoicing` is the portability anchor of the demo: the
 * same input must yield a byte-identical result in any host. Keep it that way.
 *
 * Tuning: standard, six strings indexed low→high (0..5) = E A D G B e.
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type Finger = 1 | 2 | 3 | 4

/** One string: `null` = muted; otherwise a fretted (or open, fret 0) note. */
export type StringVoicing = null | { fret: number; finger?: Finger }

/** Six entries, low→high (E A D G B e). */
export type Voicing = [
  StringVoicing,
  StringVoicing,
  StringVoicing,
  StringVoicing,
  StringVoicing,
  StringVoicing,
]

export interface VoiceMove {
  /** String index 0..5 (low→high). */
  string: number
  /** Open MIDI note for this string + fret, before/after. `null` when muted. */
  fromMidi: number | null
  toMidi: number | null
  /** Signed semitone change; `null` if the string was muted on either side. */
  semitones: number | null
  /** Plain-language note of what happened on this string. */
  kind: 'held' | 'moved' | 'muted' | 'added' | 'unchanged-mute'
}

export interface VoiceLeadingAnalysis {
  moves: VoiceMove[]
  /** Strings sounding in both voicings whose pitch did not change. */
  commonTones: number
  /** Count of strings whose pitch changed (sounding in both). */
  voicesMoved: number
  /** Sum of |semitones| across strings sounding in both voicings. */
  totalMovement: number
  /** 0..100; 100 = no movement. Deterministic function of totalMovement. */
  smoothness: number
  /** Strings that leapt a perfect-fourth (5 semitones) or more. */
  awkwardLeaps: Array<{ string: number; semitones: number }>
  /** Human-readable, deterministic summary. */
  summary: string
}

// ---------------------------------------------------------------------------
// Note / tuning constants
// ---------------------------------------------------------------------------

/** Open-string MIDI numbers, low→high: E2 A2 D3 G3 B3 E4. */
export const OPEN_STRING_MIDI = [40, 45, 50, 55, 59, 64] as const
export const STRING_LABELS = ['E', 'A', 'D', 'G', 'B', 'e'] as const

const NOTE_PC: Record<string, number> = {
  C: 0,
  'C#': 1,
  Db: 1,
  D: 2,
  'D#': 3,
  Eb: 3,
  E: 4,
  Fb: 4,
  'E#': 5,
  F: 5,
  'F#': 6,
  Gb: 6,
  G: 7,
  'G#': 8,
  Ab: 8,
  A: 9,
  'A#': 10,
  Bb: 10,
  B: 11,
  Cb: 11,
  'B#': 0,
}

const PC_NAMES = [
  'C',
  'C#',
  'D',
  'D#',
  'E',
  'F',
  'F#',
  'G',
  'G#',
  'A',
  'A#',
  'B',
] as const

/** MIDI number → note name with octave, e.g. 40 → "E2". */
export function midiToName(midi: number): string {
  const pc = ((midi % 12) + 12) % 12
  const octave = Math.floor(midi / 12) - 1
  return `${PC_NAMES[pc]}${octave}`
}

// ---------------------------------------------------------------------------
// Chord parsing
// ---------------------------------------------------------------------------

export type ChordQuality =
  | 'maj'
  | 'min'
  | 'dom7'
  | 'maj7'
  | 'min7'
  | 'sus4'
  | 'sus2'

export interface ParsedChord {
  /** Raw input, normalized. */
  symbol: string
  root: string
  rootPc: number
  quality: ChordQuality
}

/** Quality aliases → canonical quality. Order matters (longest match first). */
const QUALITY_ALIASES: Array<[RegExp, ChordQuality]> = [
  [/^(maj7|major7|M7|Δ7?)$/i, 'maj7'],
  [/^(m7|min7|-7)$/i, 'min7'],
  [/^(7|dom7|dominant7)$/i, 'dom7'],
  [/^(sus4|sus)$/i, 'sus4'],
  [/^(sus2)$/i, 'sus2'],
  [/^(m|min|-|minor)$/i, 'min'],
  [/^(|maj|major|M)$/i, 'maj'],
]

/**
 * Parse a chord symbol like "Cmaj7", "F#m", "Bb7", "Gsus4".
 * Unrecognized qualities fall back to major (deterministically) so the demo
 * never throws on odd input.
 */
export function parseChord(input: string): ParsedChord {
  const symbol = input.trim()
  const m = /^([A-Ga-g][#b]?)(.*)$/.exec(symbol)
  const rootRaw = m ? m[1] : 'C'
  const root = rootRaw.charAt(0).toUpperCase() + rootRaw.slice(1)
  const rootPc = NOTE_PC[root] ?? 0
  const qualityRaw = (m ? m[2] : '').trim()
  let quality: ChordQuality = 'maj'
  for (const [re, q] of QUALITY_ALIASES) {
    if (re.test(qualityRaw)) {
      quality = q
      break
    }
  }
  return { symbol, root, rootPc, quality }
}

// ---------------------------------------------------------------------------
// Voicing computation (movable CAGED-style barre shapes)
// ---------------------------------------------------------------------------

type ShapeDef = {
  /** Reference string the root sits on (0 = low E, 1 = A). */
  rootString: 0 | 1
  /** Relative fret per string from the barre fret `r`; `null` = muted. */
  rel: Array<number | null>
  /** Finger per string (ignored when the resulting fret is 0/open). */
  fingers: Array<Finger | undefined>
}

/** E-shape (root on low E) and A-shape (root on A) for each quality. */
const SHAPES: Record<ChordQuality, ShapeDef[]> = {
  maj: [
    { rootString: 0, rel: [0, 2, 2, 1, 0, 0], fingers: [1, 3, 4, 2, 1, 1] },
    { rootString: 1, rel: [null, 0, 2, 2, 2, 0], fingers: [undefined, 1, 2, 3, 4, 1] },
  ],
  min: [
    { rootString: 0, rel: [0, 2, 2, 0, 0, 0], fingers: [1, 3, 4, 1, 1, 1] },
    { rootString: 1, rel: [null, 0, 2, 2, 1, 0], fingers: [undefined, 1, 3, 4, 2, 1] },
  ],
  dom7: [
    { rootString: 0, rel: [0, 2, 0, 1, 0, 0], fingers: [1, 3, 1, 2, 1, 1] },
    { rootString: 1, rel: [null, 0, 2, 0, 2, 0], fingers: [undefined, 1, 3, 1, 4, 1] },
  ],
  maj7: [
    { rootString: 0, rel: [0, 2, 1, 1, 0, 0], fingers: [1, 4, 2, 3, 1, 1] },
    { rootString: 1, rel: [null, 0, 2, 1, 2, 0], fingers: [undefined, 1, 3, 2, 4, 1] },
  ],
  min7: [
    { rootString: 0, rel: [0, 2, 0, 0, 0, 0], fingers: [1, 3, 1, 1, 1, 1] },
    { rootString: 1, rel: [null, 0, 2, 0, 1, 0], fingers: [undefined, 1, 3, 1, 2, 1] },
  ],
  sus4: [
    { rootString: 0, rel: [0, 2, 2, 2, 0, 0], fingers: [1, 2, 3, 4, 1, 1] },
    { rootString: 1, rel: [null, 0, 2, 2, 3, 0], fingers: [undefined, 1, 2, 3, 4, 1] },
  ],
  sus2: [
    { rootString: 0, rel: [0, 2, 4, 4, 0, 0], fingers: [1, 2, 3, 4, 1, 1] },
    { rootString: 1, rel: [null, 0, 2, 2, 0, 0], fingers: [undefined, 1, 3, 4, 1, 1] },
  ],
}

const OPEN_PC = OPEN_STRING_MIDI.map((m) => m % 12)

function buildFromShape(shape: ShapeDef, rootPc: number): Voicing | null {
  const refOpenPc = OPEN_PC[shape.rootString]
  // Barre fret so the root lands on its reference string.
  const r = ((rootPc - refOpenPc) % 12 + 12) % 12
  const voicing = shape.rel.map((rel, i) => {
    if (rel === null) return null
    const fret = r + rel
    if (fret > 14) return null
    const finger = fret === 0 ? undefined : shape.fingers[i]
    return { fret, finger }
  })
  return voicing as Voicing
}

function maxFret(v: Voicing): number {
  return v.reduce((mx, s) => (s ? Math.max(mx, s.fret) : mx), 0)
}

function soundingCount(v: Voicing): number {
  return v.filter((s) => s !== null).length
}

/**
 * Compute a playable voicing for `chord`. `position` selects among the
 * candidate shapes (0 = lowest/most playable), wrapping deterministically.
 */
export function chordToVoicing(chord: string, position = 0): Voicing {
  const { rootPc, quality } = parseChord(chord)
  const candidates: Voicing[] = []
  for (const shape of SHAPES[quality]) {
    // A chord needs at least 4 sounding strings; octave-up variants that push
    // notes past the 14th fret get muted away and must be discarded (otherwise
    // an all-muted voicing has maxFret 0 and would wrongly sort first).
    const base = buildFromShape(shape, rootPc)
    if (base && soundingCount(base) >= 4) candidates.push(base)
    // Octave-up variant keeps higher positions reachable.
    const up = buildFromShape(
      { ...shape, rel: shape.rel.map((x) => (x === null ? null : x + 12)) },
      rootPc,
    )
    if (up && soundingCount(up) >= 4 && maxFret(up) <= 14) candidates.push(up)
  }
  // Sort by playability: lowest max fret first, then fewest muted strings.
  candidates.sort((a, b) => {
    const fa = maxFret(a)
    const fb = maxFret(b)
    if (fa !== fb) return fa - fb
    const ma = a.filter((s) => s === null).length
    const mb = b.filter((s) => s === null).length
    return ma - mb
  })
  if (candidates.length === 0) return chordToVoicing('C', 0)
  const idx = ((position % candidates.length) + candidates.length) % candidates.length
  return candidates[idx]
}

// ---------------------------------------------------------------------------
// Voice-leading analysis (the portability anchor — pure & deterministic)
// ---------------------------------------------------------------------------

function soundingMidi(s: StringVoicing, stringIndex: number): number | null {
  if (s === null) return null
  return OPEN_STRING_MIDI[stringIndex] + s.fret
}

/**
 * Analyze the voice leading from `previous` to `voicing`. Pure & deterministic:
 * the same inputs always produce the same output, in any host.
 */
export function evaluateVoicing(input: {
  voicing: Voicing
  previous?: Voicing
}): VoiceLeadingAnalysis {
  const { voicing, previous } = input

  const moves: VoiceMove[] = []
  let commonTones = 0
  let voicesMoved = 0
  let totalMovement = 0
  const awkwardLeaps: Array<{ string: number; semitones: number }> = []

  for (let i = 0; i < 6; i++) {
    const toMidi = soundingMidi(voicing[i], i)
    const fromMidi = previous ? soundingMidi(previous[i], i) : null

    if (!previous) {
      moves.push({
        string: i,
        fromMidi: null,
        toMidi,
        semitones: null,
        kind: toMidi === null ? 'unchanged-mute' : 'added',
      })
      continue
    }

    if (fromMidi === null && toMidi === null) {
      moves.push({ string: i, fromMidi, toMidi, semitones: null, kind: 'unchanged-mute' })
    } else if (fromMidi === null && toMidi !== null) {
      moves.push({ string: i, fromMidi, toMidi, semitones: null, kind: 'added' })
    } else if (fromMidi !== null && toMidi === null) {
      moves.push({ string: i, fromMidi, toMidi, semitones: null, kind: 'muted' })
    } else {
      const semitones = (toMidi as number) - (fromMidi as number)
      totalMovement += Math.abs(semitones)
      if (semitones === 0) {
        commonTones++
        moves.push({ string: i, fromMidi, toMidi, semitones, kind: 'held' })
      } else {
        voicesMoved++
        moves.push({ string: i, fromMidi, toMidi, semitones, kind: 'moved' })
        if (Math.abs(semitones) >= 5) awkwardLeaps.push({ string: i, semitones })
      }
    }
  }

  // Smoothness: 100 at zero movement, decaying 6 points per semitone moved,
  // floored at 0. Deterministic and monotonic.
  const smoothness = previous ? Math.max(0, 100 - totalMovement * 6) : 100

  const summary = previous
    ? `${voicesMoved} ${voicesMoved === 1 ? 'voice' : 'voices'} moved a total of ` +
      `${totalMovement} semitone${totalMovement === 1 ? '' : 's'}; ` +
      `${commonTones} common tone${commonTones === 1 ? '' : 's'} held; ` +
      `smoothness ${smoothness}/100` +
      (awkwardLeaps.length
        ? `; ${awkwardLeaps.length} awkward leap${awkwardLeaps.length === 1 ? '' : 's'}.`
        : '.')
    : `Initial voicing with ${moves.filter((m) => m.toMidi !== null).length} sounding strings.`

  return {
    moves,
    commonTones,
    voicesMoved,
    totalMovement,
    smoothness,
    awkwardLeaps,
    summary,
  }
}

// ---------------------------------------------------------------------------
// Text fallback + progression analysis
// ---------------------------------------------------------------------------

/** Plain-text, string-by-string description (the mandatory text fallback). */
export function describeVoicing(chord: string, voicing: Voicing): string {
  const lines = voicing.map((s, i) => {
    const label = STRING_LABELS[i]
    if (s === null) return `${label}: x (muted)`
    if (s.fret === 0) return `${label}: 0 (open) — ${midiToName(OPEN_STRING_MIDI[i])}`
    const fingerStr = s.finger ? `, finger ${s.finger}` : ''
    return `${label}: fret ${s.fret}${fingerStr} — ${midiToName(OPEN_STRING_MIDI[i] + s.fret)}`
  })
  return `${chord} voicing (low→high):\n${lines.join('\n')}`
}

export interface ProgressionAnalysis {
  chords: string[]
  voicings: Voicing[]
  transitions: Array<{ from: string; to: string } & VoiceLeadingAnalysis>
  /** Average smoothness across transitions (0..100), or 100 for <2 chords. */
  averageSmoothness: number
  summary: string
}

/** Analyze a chord progression's voice leading, transition by transition. */
export function analyzeProgression(input: { chords: string[] }): ProgressionAnalysis {
  const chords = input.chords
  const voicings = chords.map((c) => chordToVoicing(c, 0))
  const transitions: ProgressionAnalysis['transitions'] = []
  for (let i = 1; i < voicings.length; i++) {
    const analysis = evaluateVoicing({
      voicing: voicings[i],
      previous: voicings[i - 1],
    })
    transitions.push({ from: chords[i - 1], to: chords[i], ...analysis })
  }
  const averageSmoothness = transitions.length
    ? Math.round(
        transitions.reduce((sum, t) => sum + t.smoothness, 0) / transitions.length,
      )
    : 100
  const summary =
    transitions.length === 0
      ? `Single chord ${chords[0] ?? '(none)'} — no transitions to analyze.`
      : `${chords.join(' → ')}: average smoothness ${averageSmoothness}/100 across ` +
        `${transitions.length} transition${transitions.length === 1 ? '' : 's'}. ` +
        transitions
          .map((t) => `${t.from}→${t.to}: ${t.totalMovement} semitones`)
          .join(', ') +
        '.'
  return { chords, voicings, transitions, averageSmoothness, summary }
}
