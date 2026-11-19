import * as React from 'react';
import { FileIcon, UploadIcon, XIcon } from 'lucide-react';
import type { TestCategory } from '@/api/types';
import { Button } from '@/components/ui/button';
import { useStaffT } from '@/i18n/use-staff-t';
import {
  ACCEPT,
  checkFiles,
  detectFileKind,
  formatFileSize,
  type FileProblem,
} from '@/lib/diagnostics';
import { cn } from '@/lib/utils';

// §9.5 / §11.4 result upload: drag-and-drop or "Choose files". Each file is checked on
// its first bytes (same rules as the server); a rejected file gets its own message (E23)
// and is never added. Controlled: the parent owns the accepted `files`.

const PROBLEM_KEY: Record<FileProblem, string> = {
  TOO_LARGE: 'diagnostics.upload.tooLarge',
  WRONG_TYPE: 'diagnostics.upload.wrongType',
  TOO_MANY: 'diagnostics.upload.tooMany',
};

async function readKind(file: File) {
  try {
    const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
    return detectFileKind(head);
  } catch {
    return null;
  }
}

export function FileDropZone({
  category,
  files,
  onFilesChange,
  disabled,
  initialProblems,
}: {
  category: TestCategory;
  files: readonly File[];
  onFilesChange: (files: File[]) => void;
  disabled?: boolean;
  /** Styleguide only: show these messages without picking files. */
  initialProblems?: string[];
}) {
  const t = useStaffT();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = React.useState(false);
  const [reading, setReading] = React.useState(false);
  const [problems, setProblems] = React.useState<string[]>(initialProblems ?? []);
  const id = React.useId();

  const add = async (list: FileList | null) => {
    if (!list || list.length === 0 || disabled) return;
    setReading(true);
    const incoming = await Promise.all(
      Array.from(list).map(async (file) => ({
        file,
        name: file.name,
        size: file.size,
        kind: await readKind(file),
      })),
    );
    setReading(false);
    const { accepted, rejected } = checkFiles(incoming, category, files.length);
    setProblems(
      rejected.map((r) =>
        t(PROBLEM_KEY[r.problem], {
          name: r.file.name,
          types: t(`diagnostics.upload.types.${category}`),
          category: t(`diagnostics.category.${category}`),
        }),
      ),
    );
    if (accepted.length) onFilesChange([...files, ...accepted.map((a) => a.file)]);
  };

  return (
    <div className="flex flex-col gap-2">
      <p id={`${id}-label`} className="text-base font-semibold">
        {t('diagnostics.upload.label')}
      </p>
      <div
        data-testid="file-drop-zone"
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-rules`}
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void add(e.dataTransfer.files);
        }}
        className={cn(
          'flex flex-col items-center gap-2 rounded-md border border-dashed border-input px-4 py-5 text-center transition-colors duration-150',
          dragging ? 'border-foreground bg-surface-subtle' : 'bg-surface',
          disabled && 'opacity-50',
        )}
      >
        <UploadIcon className="size-4 text-muted-foreground" strokeWidth={1.75} aria-hidden />
        <p className="text-base">
          {t('diagnostics.upload.drop')}{' '}
          <span className="text-muted-foreground">{t('diagnostics.upload.or')}</span>
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
        >
          {t('diagnostics.upload.choose')}
        </Button>
        <input
          ref={inputRef}
          data-testid="file-input"
          type="file"
          multiple
          accept={ACCEPT[category]}
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => {
            void add(e.target.files);
            e.target.value = '';
          }}
        />
        <p id={`${id}-rules`} className="text-xs text-muted-foreground">
          {reading ? t('diagnostics.upload.reading') : t(`diagnostics.upload.rules.${category}`)}
        </p>
      </div>

      {problems.length ? (
        <ul
          role="alert"
          data-testid="upload-problems"
          className="flex flex-col gap-1 rounded-md border border-status-danger-border bg-status-danger-bg px-3 py-2 text-table text-error-text"
        >
          {problems.map((p, i) => (
            <li key={i}>{p}</li>
          ))}
        </ul>
      ) : null}

      {files.length ? (
        <ul aria-label={t('diagnostics.upload.picked')} className="flex flex-col">
          {files.map((f, i) => (
            <li
              key={`${f.name}-${i}`}
              className="flex h-9 items-center gap-2 border-b border-border text-table last:border-0"
            >
              <FileIcon
                className="size-4 shrink-0 text-muted-foreground"
                strokeWidth={1.75}
                aria-hidden
              />
              <span className="min-w-0 flex-1 truncate" title={f.name}>
                {f.name}
              </span>
              <span className="text-muted-foreground tabular-nums">{formatFileSize(f.size)}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={disabled}
                aria-label={t('diagnostics.upload.remove', { name: f.name })}
                onClick={() => onFilesChange(files.filter((_, j) => j !== i))}
              >
                <XIcon strokeWidth={1.75} />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-table text-muted-foreground">{t('diagnostics.upload.none')}</p>
      )}
    </div>
  );
}
