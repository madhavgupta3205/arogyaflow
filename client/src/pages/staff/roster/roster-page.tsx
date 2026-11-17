import { errorMessage } from '@/api/client';
import { useRooms, useRoster, useRosterPatch } from '@/api/queries';
import type { RosterRow } from '@/api/types';
import { StatusChip } from '@/components/chips';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableEmptyRow,
  TableErrorRow,
  TableHead,
  TableHeader,
  TableRow,
  TableSkeletonRows,
} from '@/components/ui/table';
import { toast } from '@/components/ui/toast';
import { useStaffT } from '@/i18n/use-staff-t';
import type { DoctorStatus } from '@/lib/domain';

// §11.2e Roster: doctor, dept, room (dropdown), status (Available / Break / Off duty; Busy
// read-only), current patient token. A 409 from the server (patient with the doctor,
// room taken) is shown as an error toast and the row keeps its saved value.

const COLS = 5;
const MANUAL: DoctorStatus[] = ['AVAILABLE', 'BREAK', 'OFF_DUTY'];

export default function RosterPage() {
  const t = useStaffT();
  const roster = useRoster();
  const rooms = useRooms();
  const patch = useRosterPatch();
  const consultRooms = (rooms.data ?? []).filter((r) => r.type === 'CONSULT');
  const rows = roster.data ?? [];

  function save(row: RosterRow, change: { roomCode?: string; status?: DoctorStatus }) {
    patch.mutate(
      { id: row.id, ...change },
      {
        onSuccess: () =>
          toast({ title: t('staff.roster.saved', { name: row.doctorName }), tone: 'success' }),
        onError: (err) =>
          toast({ title: t('staff.roster.failed'), description: errorMessage(err), tone: 'error' }),
      },
    );
  }

  return (
    <div className="rounded-lg border border-border bg-surface">
      <Table aria-label={t('staff.titles.roster')}>
        <TableHeader>
          <TableRow>
            <TableHead>{t('staff.roster.col.doctor')}</TableHead>
            <TableHead className="w-16">{t('staff.roster.col.dept')}</TableHead>
            <TableHead className="w-56">{t('staff.roster.col.room')}</TableHead>
            <TableHead className="w-48">{t('staff.roster.col.status')}</TableHead>
            <TableHead className="w-40">{t('staff.roster.col.current')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {roster.isPending ? (
            <TableSkeletonRows rows={6} columns={COLS} />
          ) : roster.isError && !roster.data ? (
            <TableErrorRow
              columns={COLS}
              message={t('staff.roster.error')}
              onRetry={() => void roster.refetch()}
            />
          ) : rows.length === 0 ? (
            <TableEmptyRow columns={COLS} title={t('staff.roster.empty')} />
          ) : (
            rows.map((r) => (
              <TableRow key={r.id} data-testid="roster-row">
                <TableCell className="font-semibold">{r.doctorName}</TableCell>
                <TableCell>{r.deptCode ?? t('common.dash')}</TableCell>
                <TableCell>
                  <Select
                    value={r.roomCode}
                    onValueChange={(roomCode) => roomCode !== r.roomCode && save(r, { roomCode })}
                  >
                    <SelectTrigger
                      aria-label={t('staff.roster.roomFor', { name: r.doctorName })}
                      className="h-8"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(consultRooms.length
                        ? consultRooms
                        : [{ code: r.roomCode, name: r.roomName }]
                      ).map((room) => (
                        <SelectItem key={room.code} value={room.code}>
                          {room.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </TableCell>
                <TableCell>
                  {r.status === 'BUSY' ? (
                    <span className="flex items-center gap-2">
                      <StatusChip kind="doctor" status="BUSY" />
                      <span className="text-xs text-muted-foreground">
                        {t('staff.roster.busyNote')}
                      </span>
                    </span>
                  ) : (
                    <Select
                      value={r.status}
                      onValueChange={(v) =>
                        v !== r.status && save(r, { status: v as DoctorStatus })
                      }
                    >
                      <SelectTrigger
                        aria-label={t('staff.roster.statusFor', { name: r.doctorName })}
                        className="h-8"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {MANUAL.map((s) => (
                          <SelectItem key={s} value={s}>
                            {t(`domain.doctorStatus.${s}`)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </TableCell>
                <TableCell>
                  {r.currentToken ? (
                    <span className="flex items-center gap-2">
                      <span className="font-mono font-semibold">{r.currentToken}</span>
                      {r.currentStatus ? (
                        <StatusChip kind="visit" status={r.currentStatus} />
                      ) : null}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">{t('staff.roster.none')}</span>
                  )}
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  );
}
