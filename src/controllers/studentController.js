import StudentLead from '../models/StudentLead.js';
import FollowUp from '../models/FollowUp.js';
import { generateNextNumber } from '../services/numberingService.js';
import { logAudit } from '../services/auditService.js';

export const getStudentLeads = async (req, res) => {
  try {
    const { search, status, priority, page = 1, limit = 50 } = req.query;
    const query = { deletedAt: null };

    if (status) query.status = status;
    if (priority) query.priority = priority;

    if (search) {
      query.$or = [
        { studentName: { $regex: search, $options: 'i' } },
        { collegeName: { $regex: search, $options: 'i' } },
        { projectTitle: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } },
        { phone: { $regex: search, $options: 'i' } },
        { studentId: { $regex: search, $options: 'i' } }
      ];
    }

    const skip = (Number(page) - 1) * Number(limit);
    const data = await StudentLead.find(query)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(Number(limit));

    const total = await StudentLead.countDocuments(query);

    res.json({
      success: true,
      data,
      pagination: { total, page: Number(page), limit: Number(limit), pages: Math.ceil(total / limit) }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getStudentLead = async (req, res) => {
  try {
    const data = await StudentLead.findById(req.params.id);
    if (!data) return res.status(404).json({ success: false, message: 'Student lead not found' });

    const followups = await FollowUp.find({ studentId: data._id, deletedAt: null }).sort({ followUpDate: -1 });
    res.json({ success: true, data: { ...data.toObject(), followups } });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createStudentLead = async (req, res) => {
  try {
    const studentId = await generateNextNumber('STUDENT', req.user?.companyId);
    const {
      nextFollowUp,
      followUpTime,
      followUpType,
      projectTitle,
      autoAddFollowUp = true
    } = req.body;

    const student = await StudentLead.create({
      ...req.body,
      studentId,
      status: req.body.status || (projectTitle ? 'Project Assigned' : 'New'),
      createdBy: req.user?._id
    });

    // If a project or follow-up date is provided, automatically create a Follow-up entry
    let followUpRecord = null;
    if (autoAddFollowUp && (projectTitle || nextFollowUp)) {
      const followUpDate = nextFollowUp ? new Date(nextFollowUp) : new Date(Date.now() + 24 * 60 * 60 * 1000);
      followUpRecord = await FollowUp.create({
        studentId: student._id,
        followUpDate,
        followUpTime: followUpTime || '10:00',
        followUpType: followUpType || 'Call',
        notes: projectTitle
          ? `Student Project Follow-up: ${projectTitle}${req.body.notes ? ` — ${req.body.notes}` : ''}`
          : req.body.notes || 'Initial student follow-up',
        createdBy: req.user?._id
      });

      if (!student.nextFollowUp) {
        student.nextFollowUp = followUpDate;
        await student.save();
      }
    }

    await logAudit({
      userId: req.user?._id,
      action: 'CREATE_STUDENT_LEAD',
      module: 'StudentLead',
      recordId: student._id,
      newValues: student.toObject(),
      req
    });

    res.status(201).json({ success: true, data: student, followUp: followUpRecord });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateStudentLead = async (req, res) => {
  try {
    const oldStudent = await StudentLead.findById(req.params.id);
    if (!oldStudent) return res.status(404).json({ success: false, message: 'Student lead not found' });

    const data = await StudentLead.findByIdAndUpdate(
      req.params.id,
      { ...req.body, updatedBy: req.user?._id },
      { new: true, runValidators: true }
    );

    await logAudit({
      userId: req.user?._id,
      action: 'UPDATE_STUDENT_LEAD',
      module: 'StudentLead',
      recordId: data._id,
      oldValues: oldStudent.toObject(),
      newValues: data.toObject(),
      req
    });

    res.json({ success: true, data });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const assignStudentProjectAndFollowUp = async (req, res) => {
  try {
    const student = await StudentLead.findById(req.params.id);
    if (!student) return res.status(404).json({ success: false, message: 'Student lead not found' });

    const {
      projectTitle,
      projectDomain,
      estimatedBudget,
      followUpDate,
      followUpTime,
      followUpType,
      notes,
      status
    } = req.body;

    if (!projectTitle || !projectTitle.trim()) {
      return res.status(400).json({ success: false, message: 'Project title is required' });
    }

    student.projectTitle = projectTitle.trim();
    if (projectDomain !== undefined) student.projectDomain = projectDomain;
    if (estimatedBudget !== undefined) student.estimatedBudget = Number(estimatedBudget) || 0;
    student.status = status || 'Project Assigned';
    const targetDate = followUpDate ? new Date(followUpDate) : new Date(Date.now() + 24 * 60 * 60 * 1000);
    student.nextFollowUp = targetDate;
    student.updatedBy = req.user?._id;
    await student.save();

    const followUp = await FollowUp.create({
      studentId: student._id,
      followUpDate: targetDate,
      followUpTime: followUpTime || '10:00',
      followUpType: followUpType || 'Call',
      notes: `Project "${student.projectTitle}"${notes ? ` — ${notes}` : ''}`,
      createdBy: req.user?._id
    });

    await logAudit({
      userId: req.user?._id,
      action: 'ASSIGN_STUDENT_PROJECT_FOLLOWUP',
      module: 'StudentLead',
      recordId: student._id,
      newValues: { projectTitle: student.projectTitle, followUpId: followUp._id },
      req
    });

    res.status(201).json({ success: true, data: student, followUp });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const deleteStudentLead = async (req, res) => {
  try {
    const data = await StudentLead.findByIdAndUpdate(
      req.params.id,
      { deletedAt: new Date(), updatedBy: req.user?._id },
      { new: true }
    );
    if (!data) return res.status(404).json({ success: false, message: 'Student lead not found' });

    res.json({ success: true, message: 'Student lead deleted successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
