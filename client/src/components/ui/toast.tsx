import * as React from 'react';
import { Toast as ToastPrimitive } from 'radix-ui';
import { XIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import en from '@/i18n/en.json';
import { pushToast } from '@/lib/toast-queue';

// Radix Toast (from the installed radix-ui package) with a tiny module store.
// Usage: mount <Toaster /> once, then call toast({ title, description, tone }).
// Placement: top-right, just under the 52 px top bar, so a toast never covers the
// bottom action bars (Complete / Order tests / Refer / Change band).

export type ToastTone = 'neutral' | 'success' | 'error';

export interface ToastInput {
  title: string;
  description?: string;
  tone?: ToastTone;
  /** ms; errors stay until dismissed by default */
  duration?: number;
}

interface ToastItem extends Required<Pick<ToastInput, 'title' | 'tone'>> {
  id: number;
  description?: string;
  duration: number;
  open: boolean;
}

let items: ToastItem[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

export function toast(input: ToastInput): number {
  const id = nextId++;
  const tone = input.tone ?? 'neutral';
  const item: ToastItem = {
    id,
    title: input.title,
    tone,
    duration: input.duration ?? (tone === 'error' ? Infinity : 5000),
    open: true,
  };
  if (input.description !== undefined) item.description = input.description;
  items = pushToast(items, item);
  emit();
  return id;
}

function setOpen(id: number, open: boolean) {
  items = open ? items : items.filter((t) => t.id !== id);
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Surface classes, exported so the styleguide can show static toasts. */
export function toastSurfaceClass(tone: ToastTone): string {
  return cn(
    'relative grid w-full gap-0.5 rounded-md border border-border border-l-4 bg-popover py-3 pr-10 pl-4 text-popover-foreground shadow-overlay',
    tone === 'neutral' && 'border-l-border-strong',
    tone === 'success' && 'border-l-success-fg',
    tone === 'error' && 'border-l-error-text',
  );
}

export function Toaster() {
  const list = React.useSyncExternalStore(subscribe, () => items);
  return (
    <ToastPrimitive.Provider swipeDirection="right" label={en.common.notification}>
      {list.map((t) => (
        <ToastPrimitive.Root
          key={t.id}
          open={t.open}
          duration={t.duration}
          type={t.tone === 'error' ? 'foreground' : 'background'}
          onOpenChange={(open) => setOpen(t.id, open)}
          className={cn(
            toastSurfaceClass(t.tone),
            'data-[state=open]:animate-slide-in data-[state=closed]:animate-fade-out',
          )}
        >
          <ToastPrimitive.Title className="text-base font-semibold">{t.title}</ToastPrimitive.Title>
          {t.description ? (
            <ToastPrimitive.Description className="text-table text-muted-foreground">
              {t.description}
            </ToastPrimitive.Description>
          ) : null}
          <ToastPrimitive.Close
            aria-label={en.common.dismiss}
            className="absolute top-2.5 right-2.5 rounded-sm p-1 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <XIcon className="size-4" strokeWidth={1.75} />
          </ToastPrimitive.Close>
        </ToastPrimitive.Root>
      ))}
      <ToastPrimitive.Viewport className="fixed top-[52px] right-0 z-[100] flex w-full max-w-[400px] flex-col gap-2 p-4 outline-none" />
    </ToastPrimitive.Provider>
  );
}
