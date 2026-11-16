// `npm run seed -w server`: reset the database and insert demo data (PRD §24).
import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDb, disconnectDb } from '../config/db.js';
import { env } from '../config/env.js';
import { seedDatabase } from './seedDatabase.js';

await connectDb();
console.log(`Resetting ${env.MONGODB_URI.replace(/\/\/[^@]*@/, '//***@')}`);
await mongoose.connection.dropDatabase();
await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
const counts = await seedDatabase();
console.table(counts);
console.log('Login with any seeded user, password: demo1234');
await disconnectDb();
