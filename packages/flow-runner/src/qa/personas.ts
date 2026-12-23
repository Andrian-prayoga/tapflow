/**
 * Built-in QA tester personas adapted from mobile-agent-testers `personas.json`.
 * Each persona pairs a realistic user profile & goal with concrete `DeviceEnvironmentSettings`
 * (theme, text size/font scale, contrast, reduce motion, locale/RTL, geo, color filter, network).
 */
import type { DeviceEnvironmentSettings } from '@tapflowio/agent-core'

export interface PersonaPreset {
  id: string
  platform: 'ios' | 'android'
  profile: string
  goal: string
  deviceHint: string
  environment: DeviceEnvironmentSettings
}

export const PERSONA_PRESETS: readonly PersonaPreset[] = [
  {
    id: 'anna',
    platform: 'android',
    profile: 'Retired teacher, 68, low patience with jargon, uses large text.',
    goal: 'Create an account and set up her first item without help.',
    deviceHint: 'Small phone, Android 11 (Nexus 5)',
    environment: { locale: 'en-GB', geo: [51.5072, -0.1276], fontScale: 1.3, theme: 'light' },
  },
  {
    id: 'malik',
    platform: 'android',
    profile: 'Student, 21, skips every text, taps fast, dark mode everywhere.',
    goal: 'Reach the main feature as fast as possible, skipping optional steps.',
    deviceHint: 'Pixel 7, Android 14',
    environment: { locale: 'en-US', geo: [40.7128, -74.006], fontScale: 1.0, theme: 'dark' },
  },
  {
    id: 'layla',
    platform: 'android',
    profile: 'Pharmacist, 39, reads Arabic, expects every screen to flow right to left.',
    goal: 'Do the main task end to end and check that text, icons and arrows are mirrored.',
    deviceHint: 'Pixel 6, Android 13',
    environment: { locale: 'ar-EG', geo: [30.0444, 31.2357], fontScale: 1.15, theme: 'light' },
  },
  {
    id: 'kenji',
    platform: 'android',
    profile: 'Office worker, 29, reads Japanese, uses the app one-handed on the train, flaky connection.',
    goal: 'Finish the main task in short sessions, leaving the app and coming back.',
    deviceHint: 'Pixel 4, Android 11',
    environment: { locale: 'ja-JP', geo: [35.6762, 139.6503], fontScale: 1.0, theme: 'dark', networkProfile: 'flaky' },
  },
  {
    id: 'grace',
    platform: 'android',
    profile: "Retired nurse, 74, low vision, uses Android's largest font size (200%).",
    goal: 'Read every screen and complete one task without zooming.',
    deviceHint: 'Pixel 7, Android 14, 200% font',
    environment: { locale: 'en-US', geo: [41.8781, -87.6298], fontScale: 2.0, theme: 'light', increaseContrast: true },
  },
  {
    id: 'lucia',
    platform: 'android',
    profile: 'Teacher, 47, uses the family tablet, reads Spanish.',
    goal: 'Use the main feature on the big screen and judge whether the layout uses the space.',
    deviceHint: 'Pixel Tablet, Android 14',
    environment: { locale: 'es-ES', geo: [40.4168, -3.7038], fontScale: 1.0, theme: 'light' },
  },
  {
    id: 'ravi',
    platform: 'android',
    profile: 'Shop owner, 44, reads Hindi, new to apps, careful with every button.',
    goal: 'Understand what the app is for and finish one task without English.',
    deviceHint: 'Small phone, Android 10 (Nexus 5X)',
    environment: { locale: 'hi-IN', geo: [28.6139, 77.209], fontScale: 1.15, theme: 'light' },
  },
  {
    id: 'olga',
    platform: 'android',
    profile: 'Translator, 36, reads Russian, spots clumsy wording and cut-off labels.',
    goal: 'Go through every settings screen and check that each label fits.',
    deviceHint: 'Pixel 5, Android 12',
    environment: { locale: 'ru-RU', geo: [55.7558, 37.6173], fontScale: 1.0, theme: 'dark' },
  },
  {
    id: 'felipe',
    platform: 'android',
    profile: 'Delivery rider, 27, reads Portuguese, red-green color blind, cheap phone, taps fast between deliveries.',
    goal: 'Get to the main feature as fast as possible and use it twice in a row.',
    deviceHint: 'Pixel 3a, Android 12',
    environment: { locale: 'pt-BR', geo: [-23.5505, -46.6333], fontScale: 1.15, theme: 'light', colorFilter: 'deuteranopia' },
  },
  {
    id: 'mehmet',
    platform: 'android',
    profile: 'Engineer, 33, reads Turkish, types names with İ, ş and ğ, tries odd input.',
    goal: 'Fill every text field with Turkish characters, emoji and very long text.',
    deviceHint: 'Pixel 8, Android 15',
    environment: { locale: 'tr-TR', geo: [41.0082, 28.9784], fontScale: 1.0, theme: 'dark' },
  },
  {
    id: 'clara',
    platform: 'ios',
    profile: 'Designer, 34, notices every misaligned pixel, refuses location access.',
    goal: 'Explore the app and judge whether it is worth paying for.',
    deviceHint: 'iPhone SE (3rd generation)',
    environment: { locale: 'fr-FR', geo: [48.8566, 2.3522], textSize: 'large', theme: 'light' },
  },
  {
    id: 'jonas',
    platform: 'ios',
    profile: 'Engineer, 45, uses an iPad with a large accessibility text size.',
    goal: 'Complete the main task, then try to break it with odd inputs.',
    deviceHint: 'iPad Air 11-inch (M2)',
    environment: { locale: 'de-DE', geo: [52.52, 13.405], textSize: 'accessibility-extra-large', theme: 'dark' },
  },
  {
    id: 'noah',
    platform: 'ios',
    profile: 'Sales rep, 41, big iPhone, the largest standard text size, always in a hurry.',
    goal: 'Do the main task quickly between two meetings.',
    deviceHint: 'iPhone 16 Pro Max',
    environment: { locale: 'en-US', geo: [30.2672, -97.7431], textSize: 'extra-extra-extra-large', theme: 'light' },
  },
  {
    id: 'yuki',
    platform: 'ios',
    profile: 'Student, 20, reads Japanese, dark mode, expects a polished app.',
    goal: 'Explore everything and decide whether she would recommend it to a friend.',
    deviceHint: 'iPhone 16',
    environment: { locale: 'ja-JP', geo: [34.6937, 135.5023], textSize: 'medium', theme: 'dark' },
  },
  {
    id: 'amira',
    platform: 'ios',
    profile: 'Product manager, 31, reads Arabic, expects a mirrored right-to-left layout.',
    goal: 'Complete the main task and check that navigation, icons and numbers read right to left.',
    deviceHint: 'iPhone 16 Pro',
    environment: { locale: 'ar-SA', geo: [24.7136, 46.6753], textSize: 'large', theme: 'light' },
  },
  {
    id: 'mateo',
    platform: 'ios',
    profile: 'Musician, 26, reads Spanish, holds an iPad mini in one hand.',
    goal: 'Use the main feature, leave the app in the middle of it, then come back.',
    deviceHint: 'iPad mini (A17 Pro)',
    environment: { locale: 'es-MX', geo: [19.4326, -99.1332], textSize: 'large', theme: 'light' },
  },
  {
    id: 'sven',
    platform: 'ios',
    profile: 'Retired engineer, 80, reads Swedish, the largest accessibility text on a small iPhone.',
    goal: 'Complete one task: every button must stay readable and reachable.',
    deviceHint: 'iPhone SE (3rd generation)',
    environment: {
      locale: 'sv-SE',
      geo: [59.3293, 18.0686],
      textSize: 'accessibility-extra-extra-extra-large',
      theme: 'dark',
      increaseContrast: true,
      reduceMotion: true,
    },
  },
  {
    id: 'giulia',
    platform: 'ios',
    profile: 'Lawyer, 55, reads Italian, larger accessibility text, reads every word.',
    goal: 'Read every screen, including the fine print, and check that no text is cut off.',
    deviceHint: 'iPhone 16 Plus',
    environment: { locale: 'it-IT', geo: [41.9028, 12.4964], textSize: 'accessibility-medium', theme: 'light' },
  },
  {
    id: 'minjun',
    platform: 'ios',
    profile: 'Architect, 33, reads Korean, big iPad with small text, likes dense layouts.',
    goal: 'Use the app on the big screen and report wasted space or stretched layouts.',
    deviceHint: 'iPad Pro 13-inch (M4)',
    environment: { locale: 'ko-KR', geo: [37.5665, 126.978], textSize: 'small', theme: 'dark' },
  },
  {
    id: 'wei',
    platform: 'ios',
    profile: 'Accountant, 45, reads Simplified Chinese, careful, checks every number.',
    goal: 'Complete the main task and check translations, dates and number formats.',
    deviceHint: 'iPhone 16e',
    environment: { locale: 'zh-CN', geo: [31.2304, 121.4737], textSize: 'extra-large', theme: 'light' },
  },
]

export function getPersonaPreset(id: string): PersonaPreset | undefined {
  const normalized = id.trim().toLowerCase()
  return PERSONA_PRESETS.find((p) => p.id === normalized)
}

export function listPersonaPresets(platform?: 'ios' | 'android'): readonly PersonaPreset[] {
  if (!platform) return PERSONA_PRESETS
  return PERSONA_PRESETS.filter((p) => p.platform === platform)
}
