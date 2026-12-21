import { createInstance } from "i18next";
import { initReactI18next } from "react-i18next";

import type { TranslationResource } from "./resources/en";
import { en } from "./resources/en";
import { zhCN } from "./resources/zh-CN";

export const SUPPORTED_LANGUAGES = ["en", "zh-CN"] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

const LANGUAGE_STORAGE_KEY = "maltor.design-system.language";

declare module "i18next" {
  interface CustomTypeOptions {
    defaultNS: "translation";
    resources: {
      translation: TranslationResource;
    };
  }
}

const isSupportedLanguage = (value: string): value is SupportedLanguage =>
  value === "en" || value === "zh-CN";

const readStoredLanguage = (): SupportedLanguage => {
  if (globalThis.localStorage === undefined) {
    return "en";
  }
  try {
    const stored = globalThis.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (stored !== null && isSupportedLanguage(stored)) {
      return stored;
    }
  } catch {
    // Ignore storage access errors in restricted environments.
  }

  if (
    typeof globalThis.navigator?.language === "string" &&
    globalThis.navigator.language.toLowerCase().startsWith("zh")
  ) {
    return "zh-CN";
  }

  return "en";
};

export const resources = {
  en: { translation: en },
  "zh-CN": { translation: zhCN },
} as const;

const i18n = createInstance();

const initialLanguage = readStoredLanguage();
// oxlint-disable-next-line typescript/no-floating-promises -- Synchronous initialization with inline JSON resources.
i18n.use(initReactI18next).init({
  resources,
  lng: initialLanguage,
  fallbackLng: "en",
  initAsync: false,
  interpolation: {
    escapeValue: false,
  },
});

if (globalThis.document !== undefined) {
  globalThis.document.documentElement.lang = initialLanguage;
}

export const setDesignLanguage = async (
  language: SupportedLanguage
): Promise<void> => {
  await i18n.changeLanguage(language);
  if (globalThis.document !== undefined) {
    globalThis.document.documentElement.lang = language;
  }
  if (globalThis.localStorage !== undefined) {
    try {
      globalThis.localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
    } catch {
      // Ignore storage access errors.
    }
  }
};

export { i18n };
