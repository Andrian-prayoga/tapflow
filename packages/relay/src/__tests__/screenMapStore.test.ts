import { describe, it, expect } from 'vitest'
import { ScreenMapStore } from '../lib/screenMapStore.js'

describe('ScreenMapStore', () => {
  it('records UI trees, screenshots, transitions, and taps with hit-tested labels', () => {
    const store = new ScreenMapStore()
    const meta = { visitorLabel: 'iPhone 17 Pro', platform: 'ios', appId: 'com.kaspin.pos' }

    store.recordUITree('s1', meta, [
      { role: 'text', label: '16:45', enabled: true, frame: { x: 0.05, y: 0.01, width: 0.2, height: 0.02 } },
      { role: 'text', label: 'Masuk', enabled: true, frame: { x: 0.1, y: 0.08, width: 0.8, height: 0.05 } },
      { role: 'other', label: 'Login', identifier: 'btn_login', enabled: true, frame: { x: 0.1, y: 0.6, width: 0.8, height: 0.08 } },
    ])
    store.recordScreenshot('s1', meta, Buffer.from('fake-png-login-screen'), 'png')
    store.recordAction('s1', { kind: 'tap', x: 0.5, y: 0.64 })

    store.recordUITree('s1', meta, [
      { role: 'text', label: 'Kasir', enabled: true, frame: { x: 0.1, y: 0.08, width: 0.8, height: 0.05 } },
      { role: 'other', label: 'Tambah Barang', identifier: 'btn_add', enabled: true, frame: { x: 0.1, y: 0.7, width: 0.8, height: 0.08 } },
    ])
    store.recordScreenshot('s1', meta, Buffer.from('fake-png-kasir-screen'), 'png')

    const snap = store.snapshot()
    expect(snap.appId).toBe('com.kaspin.pos')
    expect(snap.screens).toHaveLength(2)
    expect(snap.screens[0]?.title).toBe('Masuk')
    expect(snap.screens[0]?.controls).toContain('Login')
    expect(snap.edges).toHaveLength(1)
    expect(snap.edges[0]?.label).toBe('Login')
    expect(snap.screens[0]?.taps).toEqual([[0.5, 0.64]])
    expect(snap.stats.captures).toBe(2)
  })

  it('splits distinct screenshots into separate screens & transitions even without query_ui_tree', () => {
    const store = new ScreenMapStore()
    const meta = { visitorLabel: 'iPhone 17 Pro', platform: 'ios' }

    store.recordScreenshot('s2', meta, Buffer.from('screen-one-image-bytes-aaaa'), 'png')
    store.recordAction('s2', { kind: 'tap', x: 0.8, y: 0.12 })
    store.recordScreenshot('s2', meta, Buffer.from('screen-two-image-bytes-bbbb'), 'png')
    store.recordAction('s2', { kind: 'tap', x: 0.5, y: 0.85 })
    store.recordScreenshot('s2', meta, Buffer.from('screen-three-image-bytes-cccc'), 'png')
    // Returning to screen 1 should reuse node 1 and create an edge back, not duplicate it
    store.recordAction('s2', { kind: 'button', button: 'back' })
    store.recordScreenshot('s2', meta, Buffer.from('screen-one-image-bytes-aaaa'), 'png')

    const snap = store.snapshot()
    expect(snap.screens).toHaveLength(3)
    expect(snap.edges).toHaveLength(3)
    expect(snap.screens[0]?.taps).toEqual([[0.8, 0.12]])
    expect(snap.screens[1]?.taps).toEqual([[0.5, 0.85]])
  })
})
