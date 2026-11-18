import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { ExternalLinkIcon, FileTextIcon } from 'lucide-react';
import { apiBlob, errorMessage } from '@/api/client';
import type { ResultFile } from '@/api/types';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toast';
import { useStaffT } from '@/i18n/use-staff-t';
import { isImage, resultFilePath } from '@/lib/doctor';
import { cn } from '@/lib/utils';

// §11.3 review screen "test list with result files (open/preview)". Files come from the
// authenticated §9.5 route, fetched with the Bearer header as blobs, so no token is ever
// put in a URL. Images get an inline preview; every file has Open (new tab).

/** Image preview as a data URL (cached by TanStack Query; nothing to revoke). */
function usePreview(path: string, enabled: boolean) {
  return useQuery({
    queryKey: ['file-preview', path],
    queryFn: async ({ signal }) => blobToDataUrl(await apiBlob(path, signal)),
    enabled,
    staleTime: Infinity,
    retry: 1,
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.readAsDataURL(blob);
  });
}

export function ResultFiles({
  visitId,
  orderId,
  files,
  className,
}: {
  visitId: string;
  orderId: string;
  files: readonly ResultFile[];
  className?: string;
}) {
  const t = useStaffT();
  if (files.length === 0) {
    return <p className="text-table text-muted-foreground">{t('doctor.review.noFile')}</p>;
  }
  return (
    <ul className={cn('flex flex-wrap gap-3', className)}>
      {files.map((f) => (
        <ResultFileItem key={f.path} file={f} path={resultFilePath(visitId, orderId, f.path)} />
      ))}
    </ul>
  );
}

function ResultFileItem({ file, path }: { file: ResultFile; path: string }) {
  const t = useStaffT();
  const image = isImage(file.mimeType);
  const preview = usePreview(path, image);
  const url = preview.data ?? null;
  const [opening, setOpening] = React.useState(false);

  async function open() {
    // Open the tab inside the click (popup blockers), then point it at the blob.
    const tab = window.open('', '_blank');
    setOpening(true);
    try {
      // A blob: URL (browsers block opening data: URLs in a new tab).
      const blob = await apiBlob(path);
      const u = URL.createObjectURL(blob);
      if (tab) tab.location.href = u;
      else window.location.assign(u);
      window.setTimeout(() => URL.revokeObjectURL(u), 60_000);
    } catch (err) {
      tab?.close();
      toast({
        title: t('doctor.review.openFailed'),
        description: errorMessage(err),
        tone: 'error',
      });
    } finally {
      setOpening(false);
    }
  }

  return (
    <li
      className="flex w-[168px] flex-col gap-2 rounded-md border border-border bg-surface p-2"
      data-testid="result-file"
    >
      <div className="flex h-24 items-center justify-center overflow-hidden rounded-sm bg-surface-subtle">
        {image ? (
          url ? (
            <img
              src={url}
              alt={file.originalName}
              className="max-h-full max-w-full object-contain"
              data-testid="result-preview"
            />
          ) : preview.isError ? (
            <span className="px-2 text-center text-xs text-muted-foreground">
              {t('doctor.review.previewFailed')}
            </span>
          ) : (
            <Skeleton className="size-full" />
          )
        ) : (
          <FileTextIcon className="size-6 text-muted-foreground" strokeWidth={1.75} aria-hidden />
        )}
      </div>
      <span className="truncate text-xs" title={file.originalName}>
        {file.originalName}
      </span>
      <Button variant="outline" size="sm" onClick={() => void open()} disabled={opening}>
        <ExternalLinkIcon strokeWidth={1.75} />
        {opening ? t('doctor.review.opening') : t('doctor.review.open')}
      </Button>
    </li>
  );
}
