import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { io, type Socket } from 'socket.io-client';
import { getToken } from '@/lib/auth';
import { keysForEvent, STAFF_EVENTS } from '@/lib/socket-invalidation';

/**
 * §15: one Socket.IO connection that joins `rooms` (again on every reconnect), turns
 * each event into TanStack Query invalidations, and refetches everything on reconnect.
 * Returns whether the connection is live.
 */
export function useLiveUpdates(rooms: readonly string[]): boolean {
  const qc = useQueryClient();
  const [connected, setConnected] = React.useState(true);
  const roomsKey = rooms.join(',');

  React.useEffect(() => {
    const roomList = roomsKey.split(',').filter(Boolean);
    const socket: Socket = io({ auth: { token: getToken() }, transports: ['websocket'] });
    let first = true;
    socket.on('connect', () => {
      setConnected(true);
      socket.emit('join', roomList);
      if (!first) void qc.invalidateQueries();
      first = false;
    });
    socket.on('disconnect', () => setConnected(false));
    socket.on('connect_error', () => setConnected(false));
    for (const event of STAFF_EVENTS) {
      socket.on(event, (payload: unknown) => {
        for (const queryKey of keysForEvent(event, payload)) {
          void qc.invalidateQueries({ queryKey });
        }
      });
    }
    return () => {
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [qc, roomsKey]);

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
