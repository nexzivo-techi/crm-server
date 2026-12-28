import dotenv from 'dotenv';
import mongoose from 'mongoose';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import StudentLead from '../src/models/StudentLead.js';
import Project from '../src/models/Project.js';
import Client from '../src/models/Client.js';
import { generateNextNumber } from '../src/services/numberingService.js';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(scriptDirectory, '../.env') });

const isDryRun = !process.argv.includes('--apply');
const excludedLeadStatuses = ['Cancelled', 'Dropped'];

const getTrackerStatus = (project) => {
  if (project.projectStatus) return project.projectStatus;
  if (project.status === 'Completed') return 'Finished';
  if (project.status === 'Planning') return 'Pending';
  return 'Working';
};

const findClientForStudent = async (student) => {
  const filters = [];
  if (student.email) filters.push({ email: student.email });
  if (student.phone) filters.push({ phone: student.phone });
  const companyFilter = student.companyId ? { companyId: student.companyId } : {};

  if (filters.length) {
    const matchedClient = await Client.findOne({
      $or: filters,
      deletedAt: null,
      ...companyFilter
    });
    if (matchedClient) return matchedClient;
  }

  return Client.findOne({
    notes: `Student project migration source: ${student._id}`,
    deletedAt: null,
    ...companyFilter
  });
};

const migrateStudent = async (student) => {
  let project = student.assignedProject
    ? await Project.findOne({ _id: student.assignedProject, deletedAt: null })
    : null;

  if (!project) {
    project = await Project.findOne({ studentLeadId: student._id, deletedAt: null });
  }

  if (project) {
    if (project.studentLeadId && String(project.studentLeadId) !== String(student._id)) {
      throw new Error(`Project ${project.projectId || project._id} is already linked to another student`);
    }
    const trackerStatus = getTrackerStatus(project);
    if (isDryRun) return { studentId: student.studentId, action: 'link existing project', projectStatus: trackerStatus };

    project.studentLeadId = student._id;
    project.projectStatus = trackerStatus;
    if (!project.projectStatusHistory) project.projectStatusHistory = [];
    await project.save();

    if (String(student.assignedProject || '') !== String(project._id)) {
      student.assignedProject = project._id;
      await student.save();
    }
    return { studentId: student.studentId, action: 'linked existing project', projectStatus: trackerStatus };
  }

  if (isDryRun) return { studentId: student.studentId, action: 'create project', projectStatus: 'Pending' };

  const client = await findClientForStudent(student) || await createMigrationClient(student);
  const projectId = await generateNextNumber('PROJECT', student.companyId);
  project = await Project.create({
    projectId,
    projectName: student.projectTitle.trim(),
    studentLeadId: student._id,
    companyId: student.companyId,
    clientId: client._id,
    serviceType: 'Academic Project',
    technology: Array.isArray(student.technologyStack) && student.technologyStack.length
      ? student.technologyStack
      : String(student.projectDomain || '').split(',').map((technology) => technology.trim()).filter(Boolean),
    budget: Number(student.estimatedFee ?? student.estimatedBudget ?? 0),
    projectManager: student.assignedTo,
    status: 'Planning',
    projectStatus: 'Pending',
    createdBy: student.createdBy
  });

  student.assignedProject = project._id;
  await student.save();
  return { studentId: student.studentId, action: 'created and linked project', projectStatus: project.projectStatus };
};

const createMigrationClient = async (student) => {
  const clientId = await generateNextNumber('CLIENT', student.companyId);
  return Client.create({
    clientId,
    companyId: student.companyId,
    companyName: student.collegeName || student.studentName,
    name: student.studentName,
    contactPerson: student.studentName,
    email: student.email,
    phone: student.phone,
    whatsapp: student.whatsapp,
    address: student.address,
    city: student.city,
    accountManager: student.assignedTo,
    notes: `Student project migration source: ${student._id}`,
    createdBy: student.createdBy
  });
};

const run = async () => {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required');
  await mongoose.connect(process.env.MONGODB_URI);

  const students = await StudentLead.find({
    deletedAt: null,
    status: { $nin: excludedLeadStatuses },
    projectTitle: { $type: 'string', $regex: /\S/ }
  }).sort({ createdAt: 1 });

  const results = [];
  for (const student of students) {
    results.push(await migrateStudent(student));
  }

  console.log(JSON.stringify({
    mode: isDryRun ? 'dry-run' : 'apply',
    scanned: students.length,
    results
  }, null, 2));
};

run()
  .catch((error) => {
    console.error(`Student project migration failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
