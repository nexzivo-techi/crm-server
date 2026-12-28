import mongoose from 'mongoose';

const studentLeadSchema = new mongoose.Schema({
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company' },
  studentId: { type: String, unique: true, sparse: true },
  studentName: { type: String, required: true },
  collegeName: { type: String },
  course: { type: String },
  semesterOrYear: { type: String },
  phone: { type: String },
  whatsapp: { type: String },
  email: { type: String },
  leadSource: {
    type: String,
    enum: ['Website', 'Referral', 'College Workshop', 'Instagram', 'WhatsApp', 'Walk-in', 'Other'],
    default: 'Website'
  },
  projectTitle: { type: String },
  projectDomain: { type: String },
  estimatedBudget: { type: Number, default: 0 },
  status: {
    type: String,
    enum: ['New', 'Contacted', 'Project Assigned', 'In Progress', 'Completed', 'On Hold', 'Dropped'],
    default: 'New'
  },
  priority: { type: String, enum: ['Low', 'Medium', 'High', 'Urgent'], default: 'Medium' },
  nextFollowUp: { type: Date },
  notes: { type: String },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  deletedAt: { type: Date }
}, { timestamps: true });

export default mongoose.models.StudentLead || mongoose.model('StudentLead', studentLeadSchema);
