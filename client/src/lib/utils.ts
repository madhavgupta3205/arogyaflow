import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// tailwind-merge must know the custom theme scale in index.css; otherwise it reads a size
// such as `text-public` as a text colour and drops the real colour (e.g. the white label
// of a teal button). Keep in sync with the `--text-*`, `--tracking-*`, `--shadow-*` tokens.
export const CUSTOM_TEXT_SIZES = [
  '2xs',
  'table',
  'public',
  'title',
  'tv-label',
  'token',
  'tv-now',
  'alert',
  'tv-lane',
];

const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: CUSTOM_TEXT_SIZES,
      tracking: ['chip'],
      shadow: ['overlay'],
    },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
