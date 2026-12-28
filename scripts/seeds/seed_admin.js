import mongoose from 'mongoose';
import { env } from '../../src/config/env.js';
import { connectDB } from '../../src/config/database.js';
import User from '../../src/models/User.js';
import Role from '../../src/models/Role.js';

async function seedAdmin() {
  if (!env.ADMIN_EMAIL || !env.ADMIN_PASSWORD) {
    throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD before running the admin seed.');
  }

  if (env.ADMIN_PASSWORD.length < 12) {
    throw new Error('ADMIN_PASSWORD must be at least 12 characters.');
  }

  await connectDB();

  try {
    let role = await Role.findOne({ name: 'Super Admin' });
    if (!role) {
      role = await Role.create({ name: 'Super Admin', permissions: [] });
    }

    let admin = await User.findOne({ email: env.ADMIN_EMAIL });
    const isExistingAdmin = Boolean(admin);
    if (!admin) {
      admin = new User({ name: 'Super Admin', email: env.ADMIN_EMAIL });
    }

    admin.password = env.ADMIN_PASSWORD;
    admin.role = role._id;
    admin.status = 'Active';
    admin.failedLoginAttempts = 0;
    await admin.save();

    console.log(`Admin account ${isExistingAdmin ? 'updated' : 'created'} for ${env.ADMIN_EMAIL}.`);
  } finally {
    await mongoose.disconnect();
  }
}

seedAdmin().catch((error) => {
  console.error('Admin seed failed.', error.message);
  process.exitCode = 1;
});
