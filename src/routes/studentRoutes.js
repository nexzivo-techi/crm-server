import express from 'express';
import {
  getStudentLeads,
  getStudentLead,
  createStudentLead,
  updateStudentLead,
  updateStudentLeadStatus,
  getStudentStats,
  getStudentProjectStats,
  updateStudentProjectStatus,
  getStudentProjectHistory,
  exportStudentLeads,
  assignStudentProjectAndFollowUp,
  deleteStudentLead
} from '../controllers/studentController.js';
import { protect, authorize } from '../middleware/auth.js';

const router = express.Router();

router.get('/stats', protect, authorize('Lead', 'Read'), getStudentStats);
router.get('/project-stats', protect, authorize('Lead', 'Read'), getStudentProjectStats);
router.get('/export', protect, authorize('Lead', 'Read'), exportStudentLeads);
router.patch('/:id/status', protect, authorize('Lead', 'Update'), updateStudentLeadStatus);
router.patch('/:id/project-status', protect, authorize('Lead', 'Update'), updateStudentProjectStatus);
router.get('/:id/project-history', protect, authorize('Lead', 'Read'), getStudentProjectHistory);

router.route('/')
  .get(protect, authorize('Lead', 'Read'), getStudentLeads)
  .post(protect, authorize('Lead', 'Create'), createStudentLead);

router.route('/:id')
  .get(protect, authorize('Lead', 'Read'), getStudentLead)
  .put(protect, authorize('Lead', 'Update'), updateStudentLead)
  .delete(protect, authorize('Lead', 'Delete'), deleteStudentLead);

router.post('/:id/project-followup', protect, authorize('Lead', 'Update'), assignStudentProjectAndFollowUp);

export default router;
