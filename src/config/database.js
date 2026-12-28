import mongoose from 'mongoose';
import { env } from './env.js';

export async function connectDB(uri = env.MONGODB_URI) {
  if (!uri) {
    throw new Error('MONGODB_URI is required to connect to the database.');
  }

  const connection = await mongoose.connect(uri, { family: 4 });
  console.log(`MongoDB connected (${connection.connection.host}).`);
  return connection;
}
