import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { io, type Socket } from 'socket.io-client';
import { getToken } from '@/lib/auth';
import {
  keysForEvent,
  keysToRemoveForEvent,
  STAFF_EVENTS,
  type StaffEvent,
} from '@/lib/socket-invalidation';

export interface LiveOptions {
  /** Send the staff JWT (default). Public pages (patient, TV) pass false. */
  auth?: boolean;
  /** Called for every §15 event after the invalidations (e.g. TV voice on visit:called). */
  onEvent?: (event: StaffEvent, payload: unknown) => void;
}

/**
 * §15: one Socket.IO connection that joins `rooms` (again on every reconnect), turns
 * each event into TanStack Query invalidations, and refetches everything on every
 * (re)connect (E25). Returns whether the connection is live.
 */
export function useLiveUpdates(rooms: readonly string[], opts: LiveOptions = {}): boolean {
  const qc = useQueryClient();
  const [connected, setConnected] = React.useState(true);
  const roomsKey = rooms.join(',');
  const auth = opts.auth ?? true;
  const onEvent = React.useRef(opts.onEvent);
  React.useEffect(() => {
    onEvent.current = opts.onEvent;
  });

  React.useEffect(() => {
    const roomList = roomsKey.split(',').filter(Boolean);
    const socket: Socket = io({
      auth: auth ? { token: getToken() } : {},
      transports: ['websocket'],
    });
    socket.on('connect', () => {
      setConnected(true);
      socket.emit('join', roomList);
      // Refetch on every connect, the first one included: an event sent between the
      // page's first fetch and joining the rooms (or while offline) would be lost.
      void qc.invalidateQueries();
    });
    socket.on('disconnect', () => setConnected(false));
    socket.on('connect_error', () => setConnected(false));
    for (const event of STAFF_EVENTS) {
      socket.on(event, (payload: unknown) => {
        for (const queryKey of keysToRemoveForEvent(event, payload)) {
          qc.removeQueries({ queryKey });
        }
        for (const queryKey of keysForEvent(event, payload)) {
          void qc.invalidateQueries({ queryKey });
        }
        onEvent.current?.(event, payload);
      });
    }
    return () => {
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [qc, roomsKey, auth]);

  return connected;
}

/** Re-renders every `ms` (for countdowns and waited times). */
export function useNow(ms = 1000): Date {
  const [now, setNow] = React.useState(() => new Date());
  React.useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
}
