import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import User from './src/models/User.js';
import Role from './src/models/Role.js';

dotenv.config({ path: path.join(process.cwd(), '.env') });

async function seedAdmin() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);

    let superAdminRole = await Role.findOne({ name: 'Super Admin' });
    if (!superAdminRole) {
      superAdminRole = await Role.create({
        name: 'Super Admin',
        permissions: []
      });
    }

    const email = 'adminnexzivo@gmail.com';
    const password = 'Nexzivotech123';

    const existing = await User.findOne({ email });
    if (!existing) {
      await User.create({
        name: 'Super Admin',
        email,
        password,
        role: superAdminRole._id,
        status: 'Active'
      });
      console.log(`Default admin seeded: ${email} / ${password}`);
    } else {
      existing.password = password;
      existing.role = superAdminRole._id;
      existing.status = 'Active';
      existing.failedLoginAttempts = 0;
      await existing.save();
      console.log(`Admin credentials updated for: ${email}`);
    }
    process.exit(0);
  } catch (error) {
    console.error(error);
    process.exit(1);
  }
}
seedAdmin();
