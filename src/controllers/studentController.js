import mongoose from 'mongoose';
import StudentLead from '../models/StudentLead.js';
import FollowUp from '../models/FollowUp.js';
import Project from '../models/Project.js';
import Client from '../models/Client.js';
import { generateNextNumber } from '../services/numberingService.js';
import { logAudit } from '../services/auditService.js';

const EXCLUDED_STATUSES = ['Cancelled', 'Dropped'];
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^[0-9+\-()\s]{7,20}$/;
const PROJECT_STATUSES = ['Pending', 'Working', 'Finished'];

const getStudentProjectStatus = (project) => {
  if (project.projectStatus) return project.projectStatus;
  if (project.status === 'Completed') return 'Finished';
  if (project.status === 'Planning') return 'Pending';
  return 'Working';
};

const getProjectLifecycleStatus = (projectStatus) => ({
  Pending: 'Planning',
  Working: 'Active',
  Finished: 'Completed'
}[projectStatus]);

const isValidObjectId = (id) => mongoose.Types.ObjectId.isValid(id);

const sendError = (res, status, message, errors) =>
  res.status(status).json({ success: false, message, ...(errors ? { errors } : {}) });

const parseDate = (value) => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const normalizeStudentPayload = (body, existing = null) => {
  const payload = { ...body };
  if (payload.estimatedFee === undefined && payload.estimatedBudget !== undefined) {
    payload.estimatedFee = payload.estimatedBudget;
  }
  if (payload.estimatedBudget === undefined && payload.estimatedFee !== undefined) {
    payload.estimatedBudget = payload.estimatedFee;
  }
  if (payload.nextFollowUpDate === undefined && payload.nextFollowUp !== undefined) {
    payload.nextFollowUpDate = payload.nextFollowUp;
  }
  if (payload.nextFollowUp === undefined && payload.nextFollowUpDate !== undefined) {
    payload.nextFollowUp = payload.nextFollowUpDate;
  }
  if (payload.notes === undefined && payload.followUpNotes !== undefined) payload.notes = payload.followUpNotes;
  if (payload.followUpNotes === undefined && payload.notes !== undefined) payload.followUpNotes = payload.notes;
  if (payload.remarks === undefined && payload.notes !== undefined) payload.remarks = payload.notes;

  delete payload.remainingBalance;
  delete payload.paymentStatus;

  if (payload.estimatedFee !== undefined) payload.estimatedFee = Number(payload.estimatedFee);
  if (payload.estimatedBudget !== undefined) payload.estimatedBudget = Number(payload.estimatedBudget);
  if (payload.advancePaid !== undefined) payload.advancePaid = Number(payload.advancePaid);

  const estimatedFee = payload.estimatedFee ?? payload.estimatedBudget ?? existing?.estimatedFee ?? existing?.estimatedBudget ?? 0;
  let advancePaid = existing?.paymentHistory?.reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0)
    ?? existing?.advancePaid
    ?? 0;

  if (Array.isArray(payload.paymentHistory)) {
    payload.paymentHistory = payload.paymentHistory.map((payment) => ({
      amount: Number(payment.amount),
      paymentDate: parseDate(payment.paymentDate) || new Date(),
      paymentMode: payment.paymentMode,
      remarks: payment.remarks
    }));
  }

  if (payload.paymentHistory) {
    advancePaid = payload.paymentHistory.reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0);
  }

  payload.advancePaid = advancePaid;
  payload.remainingBalance = Math.max(0, estimatedFee - advancePaid);
  payload.paymentStatus = advancePaid <= 0
    ? 'Pending'
    : payload.remainingBalance <= 0
      ? 'Paid'
      : 'Partially Paid';

  if (payload.technologyStack && typeof payload.technologyStack === 'string') {
    payload.technologyStack = payload.technologyStack.split(',').map((item) => item.trim()).filter(Boolean);
  }
  return payload;
};

const validateStudentPayload = (body, isUpdate = false) => {
  const errors = [];
  if (!isUpdate && !String(body.studentName || '').trim()) errors.push('Student name is required');
  if (body.studentName !== undefined && !String(body.studentName).trim()) errors.push('Student name is required');
  if (body.email && !EMAIL_PATTERN.test(String(body.email).trim())) errors.push('Invalid email address');
  if (body.phone && !PHONE_PATTERN.test(String(body.phone).trim())) errors.push('Invalid phone number');
  if (body.alternatePhone && !PHONE_PATTERN.test(String(body.alternatePhone).trim())) errors.push('Invalid alternate phone number');

  for (const field of ['estimatedFee', 'estimatedBudget', 'advancePaid']) {
    if (body[field] !== undefined && (!Number.isFinite(Number(body[field])) || Number(body[field]) < 0)) {
      errors.push(`${field} must be a non-negative number`);
    }
  }
  if (Array.isArray(body.paymentHistory)) {
    body.paymentHistory.forEach((payment, index) => {
      if (!Number.isFinite(Number(payment.amount)) || Number(payment.amount) < 0) {
        errors.push(`Payment history amount at index ${index} must be non-negative`);
      }
    });
  }

  for (const field of ['nextFollowUp', 'nextFollowUpDate', 'submissionDate', 'paymentDate']) {
    if (body[field] && !parseDate(body[field])) errors.push(`Invalid ${field}`);
  }
  if (body.assignedTo && !isValidObjectId(body.assignedTo)) errors.push('Invalid assignedTo user id');
  if (body.assignedProject && !isValidObjectId(body.assignedProject)) errors.push('Invalid assignedProject id');
  return errors;
};

const syncStudentFollowUp = async (student, body, req, existing = null, session = null) => {
  const dateValue = body.nextFollowUpDate ?? body.nextFollowUp ?? existing?.nextFollowUpDate ?? existing?.nextFollowUp;
  if (!dateValue) return null;
  const followUpDate = parseDate(dateValue);
  if (!followUpDate) return null;

  const sameDayStart = new Date(followUpDate);
  sameDayStart.setHours(0, 0, 0, 0);
  const sameDayEnd = new Date(followUpDate);
  sameDayEnd.setHours(23, 59, 59, 999);

  const activity = {
    studentId: student._id,
    followUpDate: { $gte: sameDayStart, $lte: sameDayEnd },
    deletedAt: null
  };
  let followUpQuery = FollowUp.findOne(activity);
  if (session) followUpQuery = followUpQuery.session(session);
  const existingFollowUp = await followUpQuery;
  const values = {
    studentId: student._id,
    followUpDate,
    followUpTime: body.followUpTime || existing?.followUpTime || '10:00',
    followUpType: body.followUpType || existing?.followUpType || 'Call',
    assignedEmployee: body.assignedTo || student.assignedTo || req.user?._id,
    notes: body.followUpNotes || body.notes || existing?.followUpNotes || existing?.notes ||
      `Student follow-up: ${student.studentName}${student.projectTitle ? ` - ${student.projectTitle}` : ''}`,
    status: student.status === 'Completed' || student.status === 'Delivered' || student.status === 'Cancelled' || student.status === 'Dropped'
      ? 'Completed'
      : 'Pending',
    companyId: req.user?.companyId,
    updatedBy: req.user?._id
  };

  if (existingFollowUp) {
    return FollowUp.findByIdAndUpdate(existingFollowUp._id, values, {
      new: true,
      runValidators: true,
      ...(session ? { session } : {})
    });
  }
  const [followUp] = await FollowUp.create(
    [{ ...values, createdBy: req.user?._id }],
    session ? { session } : {}
  );
  return followUp;
};

const buildQuery = (req) => {
  const query = { deletedAt: null };
  const { status, course, projectDomain, paymentStatus, followUpDate, assignedTo } = req.query;
  if (status) query.status = status;
  if (course) query.course = course;
  if (projectDomain) query.projectDomain = projectDomain;
  if (paymentStatus) query.paymentStatus = paymentStatus;
  if (followUpDate) {
    const date = parseDate(followUpDate);
    if (date) {
      const start = new Date(date);
      start.setHours(0, 0, 0, 0);
      const end = new Date(date);
      end.setHours(23, 59, 59, 999);
      query.$or = [...(query.$or || []), { nextFollowUp: { $gte: start, $lte: end } }, { nextFollowUpDate: { $gte: start, $lte: end } }];
    }
  }
  if (assignedTo && isValidObjectId(assignedTo)) query.assignedTo = assignedTo;
  if (req.query.search) {
    const search = req.query.search;
    query.$and = [{ $or: [
      { studentName: { $regex: search, $options: 'i' } },
      { collegeName: { $regex: search, $options: 'i' } },
      { projectTitle: { $regex: search, $options: 'i' } },
      { email: { $regex: search, $options: 'i' } },
      { phone: { $regex: search, $options: 'i' } },
      { studentId: { $regex: search, $options: 'i' } }
    ] }];
  }
  return query;
};

export const getStudentLeads = async (req, res) => {
  try {
    if (req.query.projectStatus && !PROJECT_STATUSES.includes(req.query.projectStatus)) {
      return sendError(res, 400, `Project status must be one of: ${PROJECT_STATUSES.join(', ')}`);
    }
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
    const query = buildQuery(req);
    if (req.query.projectStatus && PROJECT_STATUSES.includes(req.query.projectStatus)) {
      const legacyProjectStatuses = req.query.projectStatus === 'Finished'
        ? ['Completed']
        : req.query.projectStatus === 'Pending'
          ? ['Planning']
          : ['Active', 'On Hold', 'Delayed', 'Testing', 'Ready for Deployment'];
      const projectIds = await Project.find({
        deletedAt: null,
        $or: [
          { projectStatus: req.query.projectStatus },
          { projectStatus: { $exists: false }, status: { $in: legacyProjectStatuses } }
        ]
      }).distinct('_id');
      query.assignedProject = { $in: projectIds };
    }
    const sort = req.query.sort === 'studentName' ? { studentName: 1 } : { createdAt: -1 };
    const data = await StudentLead.find(query)
      .populate('assignedTo', 'name email')
      .populate('assignedProject', 'projectId projectName status projectStatus projectStartedAt projectCompletedAt')
      .sort(sort)
      .skip((page - 1) * limit)
      .limit(limit);
    const total = await StudentLead.countDocuments(query);
    res.json({
      success: true,
      message: 'Student leads fetched successfully',
      data,
      pagination: { total, page, limit, pages: Math.ceil(total / limit) }
    });
  } catch (error) {
    sendError(res, 500, 'Unable to fetch student leads');
  }
};

export const getStudentLead = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) return sendError(res, 400, 'Invalid student id');
    const data = await StudentLead.findOne({ _id: req.params.id, deletedAt: null })
      .populate('assignedTo', 'name email')
      .populate({
        path: 'assignedProject',
        populate: [
          { path: 'projectCompletedBy', select: 'name email' },
          { path: 'projectStatusHistory.updatedBy', select: 'name email' }
        ]
      });
    if (!data) return sendError(res, 404, 'Student lead not found');
    const followups = await FollowUp.find({ studentId: data._id, deletedAt: null }).sort({ followUpDate: -1 });
    res.json({ success: true, message: 'Student lead fetched successfully', data: { ...data.toObject(), followups } });
  } catch (error) {
    sendError(res, 500, 'Unable to fetch student lead');
  }
};

export const createStudentLead = async (req, res) => {
  try {
    const errors = validateStudentPayload(req.body);
    if (errors.length) return sendError(res, 400, 'Validation failed', errors);
    const payload = normalizeStudentPayload(req.body);
    const studentId = await generateNextNumber('STUDENT', req.user?.companyId);
    const student = await StudentLead.create({
      ...payload,
      studentId,
      status: payload.status || (payload.projectTitle ? 'Project Assigned' : 'New'),
      companyId: req.user?.companyId,
      createdBy: req.user?._id
    });
    const followUp = await syncStudentFollowUp(student, req.body, req);
    await logAudit({ userId: req.user?._id, action: 'CREATE_STUDENT_LEAD', module: 'StudentLead', recordId: student._id, newValues: student.toObject(), req });
    res.status(201).json({ success: true, message: 'Student lead created successfully', data: student, followUp });
  } catch (error) {
    if (error.code === 11000) return sendError(res, 409, 'A student with this record already exists');
    if (error.name === 'ValidationError') return sendError(res, 400, 'Validation failed', Object.values(error.errors).map((item) => item.message));
    sendError(res, 500, 'Unable to create student lead');
  }
};

export const updateStudentLead = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) return sendError(res, 400, 'Invalid student id');
    const oldStudent = await StudentLead.findOne({ _id: req.params.id, deletedAt: null });
    if (!oldStudent) return sendError(res, 404, 'Student lead not found');
    const errors = validateStudentPayload(req.body, true);
    if (errors.length) return sendError(res, 400, 'Validation failed', errors);
    const payload = normalizeStudentPayload(req.body, oldStudent);
    const data = await StudentLead.findByIdAndUpdate(req.params.id, { ...payload, updatedBy: req.user?._id }, { new: true, runValidators: true });
    await syncStudentFollowUp(data, req.body, req, oldStudent);
    await logAudit({ userId: req.user?._id, action: 'UPDATE_STUDENT_LEAD', module: 'StudentLead', recordId: data._id, oldValues: oldStudent.toObject(), newValues: data.toObject(), req });
    res.json({ success: true, message: 'Student lead updated successfully', data });
  } catch (error) {
    if (error.name === 'ValidationError') return sendError(res, 400, 'Validation failed', Object.values(error.errors).map((item) => item.message));
    sendError(res, 500, 'Unable to update student lead');
  }
};

export const updateStudentLeadStatus = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) return sendError(res, 400, 'Invalid student id');
    if (!req.body.status) return sendError(res, 400, 'Status is required');
    const data = await StudentLead.findOneAndUpdate(
      { _id: req.params.id, deletedAt: null },
      { status: req.body.status, updatedBy: req.user?._id },
      { new: true, runValidators: true }
    );
    if (!data) return sendError(res, 404, 'Student lead not found');
    await syncStudentFollowUp(data, req.body, req);
    res.json({ success: true, message: 'Student status updated successfully', data });
  } catch (error) {
    sendError(res, 400, 'Unable to update student status');
  }
};

export const assignStudentProjectAndFollowUp = async (req, res) => {
  let session;
  try {
    if (!isValidObjectId(req.params.id)) return sendError(res, 400, 'Invalid student id');
    const existingStudent = await StudentLead.findOne({ _id: req.params.id, deletedAt: null });
    if (!existingStudent) return sendError(res, 404, 'Student lead not found');
    const projectTitle = String(req.body.projectTitle || existingStudent.projectTitle || '').trim();
    if (!projectTitle) return sendError(res, 400, 'Project title is required');
    const followUpDate = parseDate(req.body.followUpDate);
    if (!req.body.followUpDate || !followUpDate) return sendError(res, 400, 'A valid follow-up date is required');
    const followUpTime = req.body.followUpTime || '10:00';
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(followUpTime)) return sendError(res, 400, 'A valid follow-up time is required');
    const followUpTypes = ['Call', 'Meeting', 'Email', 'WhatsApp', 'Demo', 'Other'];
    const followUpType = req.body.followUpType || 'Call';
    if (!followUpTypes.includes(followUpType)) return sendError(res, 400, 'Invalid follow-up type');
    if (req.body.assignedTo && !isValidObjectId(req.body.assignedTo)) {
      return sendError(res, 400, 'Invalid assigned staff id');
    }
    const fee = Number(req.body.estimatedFee ?? req.body.estimatedBudget ?? existingStudent.estimatedFee ?? existingStudent.estimatedBudget ?? 0);
    if (!Number.isFinite(fee) || fee < 0) return sendError(res, 400, 'Project fee must be non-negative');

    let updatedStudent;
    let updatedProject;
    let followUpRecord;
    let createdNewProject = false;
    session = await mongoose.startSession();
    await session.withTransaction(async () => {
      const student = await StudentLead.findOne({ _id: req.params.id, deletedAt: null }).session(session);
      if (!student) {
        const notFound = new Error('Student lead not found');
        notFound.statusCode = 404;
        throw notFound;
      }

      let project = student.assignedProject
        ? await Project.findOne({ _id: student.assignedProject, deletedAt: null }).session(session)
        : null;
      if (!project) {
        project = await Project.findOne({ studentLeadId: student._id, deletedAt: null }).session(session);
      }

      if (!project) {
        const companyId = student.companyId || req.user?.companyId;
        const clientFilters = [];
        if (student.email) clientFilters.push({ email: student.email });
        if (student.phone) clientFilters.push({ phone: student.phone });
        let client = null;
        if (clientFilters.length) {
          client = await Client.findOne({
            $or: clientFilters,
            deletedAt: null,
            ...(companyId ? { companyId } : {})
          }).session(session);
        }
        if (!client) {
          const clientId = await generateNextNumber('CLIENT', companyId);
          [client] = await Client.create([{
            clientId,
            companyId,
            companyName: student.collegeName || student.studentName,
            name: student.studentName,
            contactPerson: student.studentName,
            email: student.email,
            phone: student.phone,
            whatsapp: student.whatsapp,
            address: student.address,
            city: student.city,
            accountManager: req.body.assignedTo || student.assignedTo || req.user?._id,
            createdBy: req.user?._id
          }], { session });
        }
        const projectId = await generateNextNumber('PROJECT', companyId);
        [project] = await Project.create([{
          projectId,
          projectName: projectTitle,
          studentLeadId: student._id,
          companyId,
          clientId: client._id,
          serviceType: 'Academic Project',
          technology: Array.isArray(req.body.technologyStack)
            ? req.body.technologyStack
            : String(req.body.projectDomain || '').split(',').map((item) => item.trim()).filter(Boolean),
          budget: fee,
          projectManager: req.body.assignedTo || student.assignedTo || req.user?._id,
          status: 'Planning',
          projectStatus: 'Pending',
          createdBy: req.user?._id
        }], { session });
        createdNewProject = true;
      } else {
        project.projectName = projectTitle;
        project.budget = fee;
        project.studentLeadId = student._id;
        if (req.body.projectDomain !== undefined) {
          project.technology = String(req.body.projectDomain).split(',').map((item) => item.trim()).filter(Boolean);
        } else if (Array.isArray(req.body.technologyStack)) {
          project.technology = req.body.technologyStack;
        }
        if (req.body.assignedTo) project.projectManager = req.body.assignedTo;
        if (!project.projectStatus) project.projectStatus = getStudentProjectStatus(project);
        project.updatedBy = req.user?._id;
        await project.save({ session });
      }

      student.projectTitle = projectTitle;
      if (req.body.projectDomain !== undefined) student.projectDomain = req.body.projectDomain;
      student.estimatedFee = fee;
      student.estimatedBudget = fee;
      student.assignedProject = project._id;
      student.assignedTo = req.body.assignedTo || student.assignedTo;
      student.nextFollowUp = followUpDate;
      student.nextFollowUpDate = followUpDate;
      student.updatedBy = req.user?._id;
      await student.save({ session });

      followUpRecord = await syncStudentFollowUp(
        student,
        { ...req.body, nextFollowUpDate: followUpDate, followUpTime, followUpType },
        req,
        null,
        session
      );
      updatedStudent = student;
      updatedProject = project;
    });

    await session.endSession();
    session = null;
    await logAudit({
      userId: req.user?._id,
      action: createdNewProject ? 'ASSIGN_STUDENT_PROJECT' : 'UPDATE_STUDENT_PROJECT',
      module: 'StudentLead',
      recordId: updatedStudent._id,
      newValues: { assignedProject: updatedProject._id, projectTitle, projectStatus: updatedProject.projectStatus },
      req
    });
    res.status(createdNewProject ? 201 : 200).json({
      success: true,
      message: createdNewProject ? 'Project assigned and follow-up scheduled' : 'Project and follow-up updated',
      data: updatedStudent,
      project: updatedProject,
      followUp: followUpRecord
    });
  } catch (error) {
    if (session) await session.endSession();
    if (error.statusCode) return sendError(res, error.statusCode, error.message);
    if (error.name === 'ValidationError') {
      return sendError(res, 400, 'Validation failed', Object.values(error.errors).map((item) => item.message));
    }
    if (error.code === 11000) return sendError(res, 409, 'Duplicate student project detected');
    sendError(res, 500, 'Unable to assign project and follow-up');
  }
};

export const deleteStudentLead = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) return sendError(res, 400, 'Invalid student id');
    const data = await StudentLead.findOneAndUpdate(
      { _id: req.params.id, deletedAt: null },
      { deletedAt: new Date(), updatedBy: req.user?._id },
      { new: true }
    );
    if (!data) return sendError(res, 404, 'Student lead not found');
    await FollowUp.updateMany({ studentId: data._id, deletedAt: null, status: 'Pending' }, { $set: { deletedAt: new Date(), updatedBy: req.user?._id } });
    res.json({ success: true, message: 'Student lead deleted successfully' });
  } catch (error) {
    sendError(res, 500, 'Unable to delete student lead');
  }
};

export const getStudentStats = async (req, res) => {
  try {
    const activeQuery = { deletedAt: null, status: { $nin: EXCLUDED_STATUSES } };
    const [totalStudents, studentProjects, activeFollowUps, feePipeline] = await Promise.all([
      StudentLead.countDocuments(activeQuery),
      StudentLead.countDocuments({ ...activeQuery, $or: [{ assignedProject: { $ne: null } }, { status: { $in: ['Project Confirmed', 'Project Assigned', 'In Progress', 'Completed', 'Delivered'] } }, { projectTitle: { $nin: [null, ''] } }] }),
      FollowUp.countDocuments({ deletedAt: null, status: 'Pending', studentId: { $ne: null } }),
      StudentLead.aggregate([
        { $match: activeQuery },
        { $group: { _id: null, total: { $sum: { $ifNull: ['$estimatedFee', '$estimatedBudget'] } } } }
      ])
    ]);
    res.json({
      success: true,
      message: 'Student statistics fetched successfully',
      data: {
        totalStudents,
        studentProjects,
        activeFollowUps,
        feePipeline: Number(feePipeline[0]?.total || 0)
      }
    });
  } catch (error) {
    sendError(res, 500, 'Unable to fetch student statistics');
  }
};

export const getStudentProjectStats = async (req, res) => {
  try {
    const [stats] = await StudentLead.aggregate([
      {
        $match: {
          deletedAt: null,
          status: { $nin: EXCLUDED_STATUSES },
          assignedProject: { $type: 'objectId' }
        }
      },
      {
        $lookup: {
          from: Project.collection.name,
          localField: 'assignedProject',
          foreignField: '_id',
          as: 'project'
        }
      },
      { $unwind: '$project' },
      { $match: { 'project.deletedAt': null, 'project.status': { $ne: 'Cancelled' } } },
      {
        $set: {
          trackedProjectStatus: {
            $ifNull: [
              '$project.projectStatus',
              {
                $switch: {
                  branches: [
                    { case: { $eq: ['$project.status', 'Completed'] }, then: 'Finished' },
                    { case: { $eq: ['$project.status', 'Planning'] }, then: 'Pending' }
                  ],
                  default: 'Working'
                }
              }
            ]
          }
        }
      },
      {
        $group: {
          _id: '$project._id',
          trackedProjectStatus: { $first: '$trackedProjectStatus' }
        }
      },
      {
        $group: {
          _id: null,
          totalProjects: { $sum: 1 },
          workingProjects: { $sum: { $cond: [{ $eq: ['$trackedProjectStatus', 'Working'] }, 1, 0] } },
          pendingProjects: { $sum: { $cond: [{ $eq: ['$trackedProjectStatus', 'Pending'] }, 1, 0] } },
          finishedProjects: { $sum: { $cond: [{ $eq: ['$trackedProjectStatus', 'Finished'] }, 1, 0] } }
        }
      },
      { $project: { _id: 0, totalProjects: 1, workingProjects: 1, pendingProjects: 1, finishedProjects: 1 } }
    ]);

    res.json({
      success: true,
      message: 'Student project statistics fetched successfully',
      data: stats || { totalProjects: 0, workingProjects: 0, pendingProjects: 0, finishedProjects: 0 }
    });
  } catch (error) {
    sendError(res, 500, 'Unable to fetch student project statistics');
  }
};

export const updateStudentProjectStatus = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) return sendError(res, 400, 'Invalid student id');
    const { projectStatus, remarks = '' } = req.body;
    if (!PROJECT_STATUSES.includes(projectStatus)) {
      return sendError(res, 400, `Project status must be one of: ${PROJECT_STATUSES.join(', ')}`);
    }
    if (typeof remarks !== 'string' || remarks.length > 1000) {
      return sendError(res, 400, 'Remarks must be text with a maximum length of 1000 characters');
    }

    const student = await StudentLead.findOne({ _id: req.params.id, deletedAt: null });
    if (!student) return sendError(res, 404, 'Student lead not found');
    if (!student.assignedProject) return sendError(res, 400, 'This student does not have an assigned project');

    const project = await Project.findOne({ _id: student.assignedProject, deletedAt: null });
    if (!project || project.status === 'Cancelled') return sendError(res, 400, 'This student does not have an eligible project');

    const previousStatus = getStudentProjectStatus(project);
    if (previousStatus === projectStatus) {
      return sendError(res, 409, `Project is already ${projectStatus.toLowerCase()}`);
    }

    const now = new Date();
    project.studentLeadId = student._id;
    project.projectStatus = projectStatus;
    project.status = getProjectLifecycleStatus(projectStatus);
    project.updatedBy = req.user?._id;
    if (projectStatus === 'Working') {
      project.projectStartedAt = project.projectStartedAt || now;
      project.startDate = project.startDate || now;
    }
    if (projectStatus === 'Finished') {
      project.projectCompletedAt = now;
      project.projectCompletedBy = req.user?._id;
      project.projectCompletionRemarks = remarks.trim();
      project.actualEndDate = now;
    } else {
      project.projectCompletedAt = undefined;
      project.projectCompletedBy = undefined;
      project.projectCompletionRemarks = undefined;
      project.actualEndDate = undefined;
    }
    project.projectStatusHistory.push({
      previousStatus,
      newStatus: projectStatus,
      remarks: remarks.trim(),
      updatedBy: req.user?._id,
      updatedAt: now
    });
    await project.save();

    await logAudit({
      userId: req.user?._id,
      action: 'UPDATE_STUDENT_PROJECT_STATUS',
      module: 'StudentLead',
      recordId: student._id,
      oldValues: { projectStatus: previousStatus },
      newValues: { projectStatus, projectId: project._id, remarks: remarks.trim() },
      req
    });

    const data = await StudentLead.findById(student._id).populate({
      path: 'assignedProject',
      populate: [
        { path: 'projectCompletedBy', select: 'name email' },
        { path: 'projectStatusHistory.updatedBy', select: 'name email' }
      ]
    });
    res.json({ success: true, message: 'Student project status updated successfully', data });
  } catch (error) {
    if (error.name === 'ValidationError') {
      return sendError(res, 400, 'Validation failed', Object.values(error.errors).map((item) => item.message));
    }
    sendError(res, 500, 'Unable to update student project status');
  }
};

export const getStudentProjectHistory = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) return sendError(res, 400, 'Invalid student id');
    const student = await StudentLead.findOne({ _id: req.params.id, deletedAt: null }).select('assignedProject');
    if (!student) return sendError(res, 404, 'Student lead not found');
    if (!student.assignedProject) return sendError(res, 404, 'Student project not found');

    const project = await Project.findOne({ _id: student.assignedProject, deletedAt: null })
      .select('projectStatus projectStartedAt projectCompletedAt projectCompletedBy projectCompletionRemarks projectStatusHistory')
      .populate('projectCompletedBy', 'name email')
      .populate('projectStatusHistory.updatedBy', 'name email');
    if (!project) return sendError(res, 404, 'Student project not found');

    res.json({
      success: true,
      message: 'Student project history fetched successfully',
      data: {
        projectStatus: getStudentProjectStatus(project),
        projectStartedAt: project.projectStartedAt,
        projectCompletedAt: project.projectCompletedAt,
        projectCompletedBy: project.projectCompletedBy,
        projectCompletionRemarks: project.projectCompletionRemarks,
        history: project.projectStatusHistory
      }
    });
  } catch (error) {
    sendError(res, 500, 'Unable to fetch student project history');
  }
};

const csvEscape = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;

export const exportStudentLeads = async (req, res) => {
  try {
    if (req.query.projectStatus && !PROJECT_STATUSES.includes(req.query.projectStatus)) {
      return sendError(res, 400, `Project status must be one of: ${PROJECT_STATUSES.join(', ')}`);
    }
    const query = buildQuery(req);
    if (req.query.projectStatus && PROJECT_STATUSES.includes(req.query.projectStatus)) {
      const legacyProjectStatuses = req.query.projectStatus === 'Finished'
        ? ['Completed']
        : req.query.projectStatus === 'Pending'
          ? ['Planning']
          : ['Active', 'On Hold', 'Delayed', 'Testing', 'Ready for Deployment'];
      const projectIds = await Project.find({
        deletedAt: null,
        $or: [
          { projectStatus: req.query.projectStatus },
          { projectStatus: { $exists: false }, status: { $in: legacyProjectStatuses } }
        ]
      }).distinct('_id');
      query.assignedProject = { $in: projectIds };
    }
    const data = await StudentLead.find(query)
      .populate('assignedTo', 'name email')
      .populate('assignedProject', 'projectId projectName')
      .sort({ createdAt: -1 });
    const headers = ['Student ID', 'Student Name', 'Email', 'Phone', 'College', 'Course', 'Project', 'Domain', 'Estimated Fee', 'Advance Paid', 'Remaining Balance', 'Payment Status', 'Next Follow-up', 'Status', 'Assigned To'];
    const rows = data.map((student) => [
      student.studentId,
      student.studentName,
      student.email,
      student.phone,
      student.collegeName,
      student.course,
      student.projectTitle,
      student.projectDomain,
      student.estimatedFee ?? student.estimatedBudget ?? 0,
      student.advancePaid ?? 0,
      student.remainingBalance ?? 0,
      student.paymentStatus,
      student.nextFollowUpDate || student.nextFollowUp,
      student.status,
      student.assignedTo?.name || ''
    ]);
    const csv = [headers.map(csvEscape).join(','), ...rows.map((row) => row.map(csvEscape).join(','))].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="student-leads.csv"');
    res.send(csv);
  } catch (error) {
    sendError(res, 500, 'Unable to export student leads');
  }
};
