export type QwertyKeyLayer = 'letters' | 'numbers' | 'symbols'

export interface QwertyKeypress {
  key: string
  layer: QwertyKeyLayer
  shift: boolean
}

export interface OnScreenKeyboardKey {
  label: string
  frame: { x: number; y: number; width: number; height: number }
  selected?: boolean
}

export interface OnScreenKeyboardSnapshot {
  shown: boolean
  language?: string
  keys: OnScreenKeyboardKey[]
}

export interface OnScreenKeyboardDriver {
  show(): Promise<void>
  read(): Promise<OnScreenKeyboardSnapshot>
  tap(key: OnScreenKeyboardKey): Promise<void>
}

const SHIFTED_KEYS: Record<string, string> = {
  '!': '1',
  '@': '2',
  '#': '3',
  '$': '4',
  '%': '5',
  '^': '6',
  '&': '7',
  '*': '8',
  '(': '9',
  ')': '0',
  '_': '-',
  '+': '=',
  '{': '[',
  '}': ']',
  '|': '\\',
  ':': ';',
  '"': "'",
  '<': ',',
  '>': '.',
  '?': '/',
  '~': '`',
}

const SYMBOL_KEYS = new Set(['[', ']', '\\', ';', "'", '`', '/'])

export function qwertyKeypress(character: string): QwertyKeypress | undefined {
  if (/^[a-z]$/.test(character)) return { key: character, layer: 'letters', shift: false }
  if (/^[A-Z]$/.test(character)) return { key: character.toLowerCase(), layer: 'letters', shift: true }
  if (/^[0-9]$/.test(character)) return { key: character, layer: 'numbers', shift: false }
  if (character === ' ') return { key: 'space', layer: 'letters', shift: false }

  const shifted = SHIFTED_KEYS[character]
  if (shifted !== undefined) {
    const layer = SYMBOL_KEYS.has(shifted) ? 'symbols' : shifted === ',' || shifted === '.' ? 'letters' : 'numbers'
    return { key: shifted, layer, shift: true }
  }
  if (character !== '' && '-='.includes(character)) return { key: character, layer: 'numbers', shift: false }
  if (character !== '' && ',.'.includes(character)) return { key: character, layer: 'letters', shift: false }
  if (SYMBOL_KEYS.has(character)) return { key: character, layer: 'symbols', shift: false }
  if (character === '/') return { key: character, layer: 'symbols', shift: false }
  return undefined
}

export function normalizeKeyboardKeyLabel(label: string): string {
  const normalized = label.trim().toLowerCase().replace(/\s+/g, ' ')
  if (['space', 'space bar', 'spacebar', 'english (us)', 'english (us) (qwerty)'].includes(normalized)) return 'space'
  if (['shift', 'shift key', 'caps lock', '⇧'].includes(normalized)) return 'shift'
  if (['123', '?123'].includes(normalized)) return '123'
  if (['#+=', '=\\<', '=<?>', 'symbols'].includes(normalized)) return 'symbols'
  if (['abc', 'letters'].includes(normalized)) return 'abc'
  return normalized
}

function layerOf(keys: OnScreenKeyboardKey[]): QwertyKeyLayer | undefined {
  const labels = keys.map((key) => normalizeKeyboardKeyLabel(key.label))
  if (labels.filter((label) => /^[a-z]$/.test(label)).length >= 4) return 'letters'
  if (labels.filter((label) => /^[0-9]$/.test(label)).length >= 5) return 'numbers'
  if (labels.some((label) => ['abc', 'symbols'].includes(label))) return 'symbols'
  return undefined
}

function keyFor(keys: OnScreenKeyboardKey[], label: string): OnScreenKeyboardKey | undefined {
  const normalized = normalizeKeyboardKeyLabel(label)
  return keys.find((key) => normalizeKeyboardKeyLabel(key.label) === normalized)
}

function shiftState(keys: OnScreenKeyboardKey[]): boolean | undefined {
  const shift = keyFor(keys, 'shift')
  if (shift?.selected !== undefined) return shift.selected
  const letters = keys.filter((key) => /^[a-z]$/i.test(key.label.trim()))
  if (letters.length === 0) return undefined
  const upper = letters.filter((key) => key.label.trim() === key.label.trim().toUpperCase()).length
  const lower = letters.filter((key) => key.label.trim() === key.label.trim().toLowerCase()).length
  if (upper >= 4 && lower === 0) return true
  if (lower >= 4 && upper === 0) return false
  return undefined
}

function navigationKey(keys: OnScreenKeyboardKey[], from: QwertyKeyLayer, to: QwertyKeyLayer): OnScreenKeyboardKey | undefined {
  if (to === 'letters') return keyFor(keys, 'abc')
  if (to === 'numbers') return keyFor(keys, '123')
  if (from === 'letters') return keyFor(keys, '123')
  return keyFor(keys, 'symbols')
}

async function moveToLayer(
  driver: OnScreenKeyboardDriver,
  initial: OnScreenKeyboardSnapshot,
  target: QwertyKeyLayer,
): Promise<OnScreenKeyboardSnapshot> {
  let snapshot = initial
  for (let attempt = 0; attempt < 3; attempt++) {
    const current = layerOf(snapshot.keys)
    if (!current) throw new Error('Cannot identify the visible keyboard layout')
    if (current === target) return snapshot
    const navigation = navigationKey(snapshot.keys, current, target)
    if (!navigation) throw new Error(`The visible keyboard has no control to open its ${target} layout`)
    await driver.tap(navigation)
    snapshot = await driver.read()
    if (!snapshot.shown) throw new Error('The software keyboard closed while changing layouts')
  }
  if (layerOf(snapshot.keys) !== target) throw new Error(`Could not open the keyboard ${target} layout`)
  return snapshot
}

export async function typeOnScreenKeyboard(
  text: string,
  driver: OnScreenKeyboardDriver,
  expectedLanguage: string,
): Promise<void> {
  const plan = [...text].map((character) => {
    const keypress = qwertyKeypress(character)
    if (!keypress) throw new Error('Only printable ASCII can be typed with the US-QWERTY keyboard')
    return keypress
  })
  if (plan.length === 0) return

  await driver.show()
  let snapshot = await driver.read()
  if (!snapshot.shown) throw new Error('The software keyboard is not visible; focus the text field and try again')
  if (snapshot.language !== expectedLanguage) {
    throw new Error(`Typing requires a confirmed ${expectedLanguage} keyboard`)
  }
  const initialLayer = layerOf(snapshot.keys)
  if (!initialLayer) throw new Error('Cannot identify the visible keyboard layout')

  for (const layer of new Set(plan.map((key) => key.layer))) {
    snapshot = await moveToLayer(driver, snapshot, layer)
    const missing = plan.filter((key) => key.layer === layer).find((key) => !keyFor(snapshot.keys, key.key))
    if (missing) throw new Error(`The visible keyboard does not expose the required key "${missing.key}"`)
    if (plan.some((key) => key.layer === layer && key.shift) && !keyFor(snapshot.keys, 'shift')) {
      throw new Error('The visible keyboard has no Shift key')
    }
  }
  snapshot = await moveToLayer(driver, snapshot, initialLayer)

  let shifted = shiftState(snapshot.keys)
  if (shifted === undefined) throw new Error('Cannot verify the software keyboard Shift state')
  let refreshShift = false
  for (let index = 0; index < plan.length; index++) {
    const keypress = plan[index]!
    if (layerOf(snapshot.keys) !== keypress.layer) {
      snapshot = await moveToLayer(driver, snapshot, keypress.layer)
      const currentShift = shiftState(snapshot.keys)
      if (currentShift !== undefined) shifted = currentShift
    } else if (refreshShift) {
      snapshot = await driver.read()
      if (!snapshot.shown) throw new Error('The software keyboard closed while typing')
      const currentShift = shiftState(snapshot.keys)
      if (currentShift === undefined) throw new Error('Cannot verify the software keyboard Shift state')
      shifted = currentShift
      refreshShift = false
    }

    if (shifted !== keypress.shift) {
      const shift = keyFor(snapshot.keys, 'shift')
      if (!shift) throw new Error('The visible keyboard has no Shift key')
      await driver.tap(shift)
      snapshot = await driver.read()
      if (!snapshot.shown) throw new Error('The software keyboard closed while changing Shift state')
      shifted = shiftState(snapshot.keys)
      if (shifted !== keypress.shift) throw new Error('The software keyboard did not accept the Shift key')
    }

    const key = keyFor(snapshot.keys, keypress.key)
    if (!key) throw new Error(`The visible keyboard no longer exposes the required key "${keypress.key}"`)
    await driver.tap(key)
    if (shifted) shifted = false
    if ('.!?'.includes(text[index] ?? '') && text[index + 1] === ' ') refreshShift = true
  }
}
