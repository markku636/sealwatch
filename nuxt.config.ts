// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },

  css: ['~/assets/css/main.css'],

  modules: [
    '@nuxt/ui',
    '@nuxt/icon',
    '@pinia/nuxt',
    'nuxt-auth-utils',
    '@nuxtjs/i18n',
    '@vueuse/nuxt',
  ],

  i18n: {
    vueI18n: './i18n.config.ts',
    locales: [
      { code: 'ab', name: 'Аԥсуа бызшәа' },
      { code: 'af', name: 'Afrikaans' },
      { code: 'ang', name: 'Englisc' },
      { code: 'ar', name: 'العربية' },
      { code: 'ar-SY', name: 'العربية (سوريا)' },
      { code: 'bar', name: 'Boarisch' },
      { code: 'be', name: 'Беларуская' },
      { code: 'bg-BG', name: 'Български' },
      { code: 'bn', name: 'বাংলা' },
      { code: 'ca', name: 'Català' },
      { code: 'ckb', name: 'کوردی' },
      { code: 'cs-CZ', name: 'Čeština' },
      { code: 'da-DK', name: 'Dansk' },
      { code: 'de-CH', name: 'Deutsch (Schweiz)' },
      { code: 'de-DE', name: 'Deutsch' },
      { code: 'el-GR', name: 'Ελληνικά' },
      { code: 'en', name: 'English' },
      { code: 'enm', name: 'Middel Englisch' },
      { code: 'es-ES', name: 'Español' },
      { code: 'et-EE', name: 'Eesti' },
      { code: 'eu', name: 'Euskara' },
      { code: 'fa', name: 'فارسی' },
      { code: 'fi', name: 'Suomi' },
      { code: 'fr-FR', name: 'Français' },
      { code: 'ga', name: 'Gaeilge' },
      { code: 'gl', name: 'Galego' },
      { code: 'he', name: 'עברית' },
      { code: 'he-IL', name: 'עברית (ישראל)' },
      { code: 'hi', name: 'हिन्दी' },
      { code: 'hr-HR', name: 'Hrvatski' },
      { code: 'hu', name: 'Magyar' },
      { code: 'id-ID', name: 'Bahasa Indonesia' },
      { code: 'it-IT', name: 'Italiano' },
      { code: 'ja', name: '日本語' },
      { code: 'ka', name: 'ქართული' },
      { code: 'ko-KR', name: '한국어' },
      { code: 'lt', name: 'Lietuvių' },
      { code: 'lv', name: 'Latviešu' },
      { code: 'lzh', name: '文言' },
      { code: 'mk', name: 'Македонски' },
      { code: 'ml', name: 'മലയാളം' },
      { code: 'ms', name: 'Bahasa Melayu' },
      { code: 'my', name: 'မြန်မာ' },
      { code: 'nb-NO', name: 'Norsk Bokmål' },
      { code: 'ne', name: 'नेपाली' },
      { code: 'nl-NL', name: 'Nederlands' },
      { code: 'pa', name: 'ਪੰਜਾਬੀ' },
      { code: 'pa-PK', name: 'پنجابی' },
      { code: 'pl', name: 'Polski' },
      { code: 'pt', name: 'Português' },
      { code: 'pt-BR', name: 'Português (Brasil)' },
      { code: 'pt-PT', name: 'Português (Portugal)' },
      { code: 'ro', name: 'Română' },
      { code: 'ru-RU', name: 'Русский' },
      { code: 'sk', name: 'Slovenčina' },
      { code: 'sl-SI', name: 'Slovenščina' },
      { code: 'sq', name: 'Shqip' },
      { code: 'sr', name: 'Српски' },
      { code: 'sr-latn', name: 'Srpski (Latinica)' },
      { code: 'sv-SE', name: 'Svenska' },
      { code: 'te', name: 'తెలుగు' },
      { code: 'th-TH', name: 'ไทย' },
      { code: 'tr-TR', name: 'Türkçe' },
      { code: 'ug', name: 'ئۇيغۇرچە' },
      { code: 'uk-UA', name: 'Українська' },
      { code: 'ur', name: 'اردو' },
      { code: 'uz', name: 'Oʻzbekcha' },
      { code: 'vi-VN', name: 'Tiếng Việt' },
      { code: 'xh', name: 'isiXhosa' },
      { code: 'yue', name: '粵語' },
      { code: 'zh-CN', name: '简体中文' },
      { code: 'zh-HK', name: '繁體中文 (香港)' },
      { code: 'zh-TW', name: '繁體中文' },
    ],
    defaultLocale: 'en',
    // 語系藏在路由：英文（預設）不帶前綴，其他語系帶前綴（例如 /zh-TW/monitors）。
    strategy: 'prefix_except_default',
    // 語系經路由 + cookie；用 cookie 保留目前語系，但不讓瀏覽器語言在無前綴路由強制 reset。
    detectBrowserLanguage: {
      useCookie: true,
      cookieKey: 'nuxt-i18n',
      redirectOn: 'no prefix',
      alwaysRedirect: false,
      fallbackLocale: 'en',
    },
  },

  // Color mode configuration
  colorMode: {
    preference: 'system', // default value - will be overridden by cookie if exists
    fallback: 'dark',
    classSuffix: '',
    storageKey: 'nuxt-color-mode',
  },

  runtimeConfig: {
    jwtSecret: process.env.JWT_SECRET || 'default-secret-change-in-production',
    databaseUrl: process.env.DATABASE_URL,
    backendUrl: process.env.BACKEND_URL || 'http://localhost:3001',
    session: {
      // Used by nuxt-auth-utils for signing cookies
      password: process.env.NUXT_SESSION_PASSWORD || 'change-this-session-password-at-least-32-chars-long',
    },
    public: {
      appUrl: process.env.NUXT_PUBLIC_APP_URL || 'http://localhost:3000',
      backendUrl: process.env.NUXT_PUBLIC_BACKEND_URL || 'http://localhost:3001',
    }
  },

  nitro: {
    experimental: {
      tasks: true,
    },
  },

  typescript: {
    strict: false,
    typeCheck: false,
  },
})
