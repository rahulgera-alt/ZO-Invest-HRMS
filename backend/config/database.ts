import mongoose from "mongoose";
import { env } from "./env";

let connected = false;

export async function connectDatabase(uri: string = env.mongodbUri): Promise<typeof mongoose> {
  if (connected && mongoose.connection.readyState === 1) {
    return mongoose;
  }
  mongoose.set("strictQuery", true);
  await mongoose.connect(uri, {
    maxPoolSize: 20,
    serverSelectionTimeoutMS: 10_000,
  });
  connected = true;
  if (!env.isTest) {
    console.log(`[db] Connected to MongoDB (${mongoose.connection.name})`);
  }
  return mongoose;
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  connected = false;
}

export function isDatabaseReady(): boolean {
  return mongoose.connection.readyState === 1;
}
