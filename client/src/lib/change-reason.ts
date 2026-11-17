// §8.9: changing the suggested band needs a reason from the dropdown; "Other" needs text.
import type { ChangeReason } from './domain';

export interface ReasonValue {
  choice: ChangeReason | null;
  other: string;
}

export const EMPTY_REASON: ReasonValue = { choice: null, other: '' };

/** The reason string sent to the server, or null while it is incomplete. */
export function buildChangeReason(
  v: ReasonValue,
  labels: Record<ChangeReason, string>,
): string | null {
  if (!v.choice) return null;
  if (v.choice === 'OTHER') {
    const text = v.other.trim();
    return text ? `${labels.OTHER}: ${text}`.slice(0, 500) : null;
  }
  return labels[v.choice];
}
