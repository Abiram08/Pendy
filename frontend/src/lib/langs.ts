export const LANGS = [
  { code: 'en-IN', name: 'English', native: 'English' },
  { code: 'ta-IN', name: 'Tamil', native: 'தமிழ்' },
  { code: 'hi-IN', name: 'Hindi', native: 'हिन्दी' },
  { code: 'te-IN', name: 'Telugu', native: 'తెలుగు' },
  { code: 'kn-IN', name: 'Kannada', native: 'ಕನ್ನಡ' },
  { code: 'ml-IN', name: 'Malayalam', native: 'മലയാളം' },
  { code: 'bn-IN', name: 'Bengali', native: 'বাংলা' },
  { code: 'mr-IN', name: 'Marathi', native: 'मराठी' },
  { code: 'gu-IN', name: 'Gujarati', native: 'ગુજરાતી' },
  { code: 'pa-IN', name: 'Punjabi', native: 'ਪੰਜਾਬੀ' },
  { code: 'od-IN', name: 'Odia', native: 'ଓଡ଼ିଆ' },
] as const

export type LangCode = (typeof LANGS)[number]['code']

export function langName(code: string): string {
  return LANGS.find((l) => l.code === code)?.name ?? 'English'
}

const SCRIPTS: [RegExp, LangCode][] = [
  [/[\u0B80-\u0BFF]/, 'ta-IN'],
  [/[\u0900-\u097F]/, 'hi-IN'],
  [/[\u0C00-\u0C7F]/, 'te-IN'],
  [/[\u0C80-\u0CFF]/, 'kn-IN'],
  [/[\u0D00-\u0D7F]/, 'ml-IN'],
  [/[\u0980-\u09FF]/, 'bn-IN'],
  [/[\u0A80-\u0AFF]/, 'gu-IN'],
  [/[\u0A00-\u0A7F]/, 'pa-IN'],
  [/[\u0B00-\u0B7F]/, 'od-IN'],
]

/** The voice to read a text in, from the letters it is written with. Hindi and Marathi share letters, so the hint decides. */
export function voiceFor(text: string, hint = ''): LangCode {
  const code = SCRIPTS.find(([re]) => re.test(text))?.[1] ?? 'en-IN'
  return code === 'hi-IN' && hint === 'mr-IN' ? 'mr-IN' : code
}
