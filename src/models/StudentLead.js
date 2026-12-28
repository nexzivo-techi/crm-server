import mongoose from 'mongoose';

const studentLeadSchema = new mongoose.Schema({
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company' },
  studentId: { type: String, unique: true, sparse: true },
  studentName: { type: String, required: true },
  email: { type: String, trim: true, lowercase: true },
  phone: { type: String, trim: true },
  alternatePhone: { type: String, trim: true },
  whatsapp: { type: String, trim: true },
  collegeName: { type: String },
  universityName: { type: String },
  course: { type: String },
  department: { type: String },
  branch: { type: String },
  semesterOrYear: { type: String },
  academicYear: { type: String },
  city: { type: String },
  address: { type: String },
  leadSource: {
    type: String,
    enum: ['Website', 'Referral', 'College Workshop', 'Instagram', 'WhatsApp', 'Walk-in', 'Other'],
    default: 'Website'
  },
  projectTitle: { type: String },
  projectDomain: { type: String },
  technologyStack: [{ type: String }],
  projectType: { type: String },
  projectDescription: { type: String },
  projectRequirements: { type: String },
  submissionDate: { type: Date },
  assignedProject: { type: mongoose.Schema.Types.ObjectId, ref: 'Project' },
  estimatedBudget: { type: Number, default: 0 },
  estimatedFee: { type: Number, default: 0 },
  advancePaid: { type: Number, default: 0 },
  remainingBalance: { type: Number, default: 0 },
  paymentStatus: { type: String, enum: ['Pending', 'Partially Paid', 'Paid'], default: 'Pending' },
  paymentMode: { type: String },
  paymentDate: { type: Date },
  paymentHistory: [{
    amount: { type: Number, required: true, min: 0 },
    paymentDate: { type: Date, default: Date.now },
    paymentMode: { type: String },
    remarks: { type: String },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
  }],
  status: {
    type: String,
    enum: ['New', 'New Lead', 'Contacted', 'Interested', 'Project Confirmed', 'Project Assigned', 'In Progress', 'Completed', 'Delivered', 'On Hold', 'Cancelled', 'Dropped'],
    default: 'New'
  },
  priority: { type: String, enum: ['Low', 'Medium', 'High', 'Urgent'], default: 'Medium' },
  nextFollowUp: { type: Date },
  nextFollowUpDate: { type: Date },
  followUpNotes: { type: String },
  notes: { type: String },
  remarks: { type: String },
  assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  deletedAt: { type: Date }
}, { timestamps: true });

export default mongoose.models.StudentLead || mongoose.model('StudentLead', studentLeadSchema);
