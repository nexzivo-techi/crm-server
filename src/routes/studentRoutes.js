import express from 'express';
import {
  getStudentLeads,
  getStudentLead,
  createStudentLead,
  updateStudentLead,
  assignStudentProjectAndFollowUp,
  deleteStudentLead
} from '../controllers/studentController.js';
import { protect, authorize } from '../middleware/auth.js';

const router = express.Router();

router.route('/')
  .get(protect, authorize('Lead', 'Read'), getStudentLeads)
  .post(protect, authorize('Lead', 'Create'), createStudentLead);

router.route('/:id')
  .get(protect, authorize('Lead', 'Read'), getStudentLead)
  .put(protect, authorize('Lead', 'Update'), updateStudentLead)
  .delete(protect, authorize('Lead', 'Delete'), deleteStudentLead);

router.post('/:id/project-followup', protect, authorize('Lead', 'Update'), assignStudentProjectAndFollowUp);

export default router;
