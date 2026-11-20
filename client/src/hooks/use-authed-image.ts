import { useQuery } from '@tanstack/react-query';
import { apiBlob } from '@/api/client';

/**
 * An authenticated image as a data URL (cached by TanStack Query; nothing to revoke).
 * Result files use ['file-preview', path]; the fusion viewer reuses the same cache for the
 * MRI and PET originals and passes its own key for the fused image (Prompt 10).
 */
export function useAuthedImage(
  path: string | null,
  enabled: boolean,
  queryKey: readonly unknown[] = ['file-preview', path],
) {
  return useQuery({
    queryKey,
    queryFn: async ({ signal }) => blobToDataUrl(await apiBlob(path!, signal)),
    enabled: enabled && path !== null,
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
