import mongoose from 'mongoose';
import app from './app.js';
import { env, validateServerEnv } from './config/env.js';
import { connectDB } from './config/database.js';
import { initCronJobs } from './services/cronService.js';

async function startServer() {
  validateServerEnv();
  await connectDB();
  const scheduledJobs = initCronJobs();

  const server = app.listen(env.PORT, () => {
    console.log(`CRM API listening on port ${env.PORT}`);
  });

  const shutdown = (signal) => {
    console.log(`Received ${signal}; shutting down.`);
    scheduledJobs.forEach((job) => job.stop());
    server.close(async (error) => {
      if (error) {
        console.error('HTTP server shutdown failed.', error.name);
        process.exitCode = 1;
      }

      await mongoose.disconnect();
    });
  };

  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
}

startServer().catch((error) => {
  if (env.NODE_ENV === 'development') {
    console.error('CRM API startup failed.', error.stack || error);
  } else {
    console.error('CRM API startup failed.', error.name || 'Error');
  }
  process.exitCode = 1;
});
