import { useTranslation } from 'react-i18next';

/** Staff, Doctor and Diagnostics screens are English only (§14.1). */
export function useStaffT() {
  return useTranslation(undefined, { lng: 'en' }).t;
}

/** Hindi strings for the slip and the chip labels, whatever the UI language. */
export function useHindiT() {
  return useTranslation(undefined, { lng: 'hi' }).t;
}

/** English strings whatever the UI language (the bilingual TV board shows both). */
export function useEnglishT() {
  return useTranslation(undefined, { lng: 'en' }).t;
}
