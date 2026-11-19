import * as React from 'react';
import { FileDropZone } from '@/components/file-drop-zone';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { DIAGNOSTICS_SECTION } from './sample-data';

// Prompt 8: the design-system parts added for the Diagnostics Desk (§11.4).

const sample = (name: string, bytes: number[]) =>
  new File([new Uint8Array(bytes)], name, { type: 'application/pdf' });

export function DiagnosticsPartsSection({
  Section,
  Sub,
}: {
  Section: React.ComponentType<{
    id: string;
    title: string;
    note?: string;
    children: React.ReactNode;
  }>;
  Sub: React.ComponentType<{ title: string; children: React.ReactNode }>;
}) {
  const [files, setFiles] = React.useState<File[]>(() => [
    sample('cbc-report.pdf', [0x25, 0x50, 0x44, 0x46, 0x2d]),
  ]);
  const [empty, setEmpty] = React.useState<File[]>([]);
  return (
    <Section
      id={DIAGNOSTICS_SECTION.id}
      title={DIAGNOSTICS_SECTION.label}
      note="Built for the Diagnostics Desk (Prompt 8). Files are checked on their first bytes, like the server."
    >
      <div className="grid gap-6 lg:grid-cols-2">
        <Sub title="File drop zone — empty (radiology)">
          <FileDropZone category="RADIOLOGY" files={empty} onFilesChange={setEmpty} />
        </Sub>
        <Sub title="File drop zone — a file picked, with E23 messages (lab)">
          <FileDropZone
            category="LAB"
            files={files}
            onFilesChange={setFiles}
            initialProblems={[
              'report.docx: only PDF, JPG or PNG files are accepted for lab tests.',
              'scan.png is larger than 10 MB. Choose a smaller file.',
            ]}
          />
        </Sub>
        <Sub title="Sheet (side drawer, 480 px, Esc closes)">
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="outline">Open sheet</Button>
            </SheetTrigger>
            <SheetContent>
              <SheetHeader>
                <SheetTitle>X-ray · O-014</SheetTitle>
                <SheetDescription>
                  Upload the result, or cancel the test with a reason.
                </SheetDescription>
              </SheetHeader>
              <SheetBody>
                <p className="text-base text-muted-foreground">Body scrolls on its own.</p>
              </SheetBody>
              <SheetFooter>
                <Button>Mark completed</Button>
                <Button variant="outline" className="ml-auto">
                  Cancel test
                </Button>
              </SheetFooter>
            </SheetContent>
          </Sheet>
        </Sub>
      </div>
    </Section>
  );
}
