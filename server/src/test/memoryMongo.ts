import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach } from 'vitest';

/** Starts an in-memory MongoDB for the current test file; wipes it before each test. */
export function useMemoryMongo(opts: { resetEach?: boolean } = { resetEach: true }): void {
  let server: MongoMemoryServer;

  beforeAll(async () => {
    server = await MongoMemoryServer.create();
    await mongoose.connect(server.getUri());
    await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
  }, 120_000);

  if (opts.resetEach) {
    beforeEach(async () => {
      const cols = await mongoose.connection.db!.collections();
      await Promise.all(cols.map((c) => c.deleteMany({})));
    });
  }

  afterAll(async () => {
    await mongoose.disconnect();
    await server?.stop();
  });
}
