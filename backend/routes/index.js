import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { isMongoConnected, getDbHealth } from '../../db/connection.js';
import { checkOllamaStatus } from '../../ai/services/ollamaService.js';
import { isMailerConfigured, getMailerStatus } from '../utils/email.js';
import { getEmailSchedulerStatus } from '../services/email/emailScheduler.js';
import { getJwtSecret } from '../middleware/auth.js';
import EmailIntegration from '../../db/models/EmailIntegration.js';
import authRoutes from './authRoutes.js';
import clientRoutes from './clientRoutes.js';
import ticketRoutes from './ticketRoutes.js';
import taskRoutes from './taskRoutes.js';
import userRoutes from './userRoutes.js';
import projectRoutes from './projectRoutes.js';
import deploymentRoutes from './deploymentRoutes.js';
import commentRoutes from './commentRoutes.js';
import attachmentRoutes from './attachmentRoutes.js';
import timeLogRoutes from './timeLogRoutes.js';
import notificationRoutes from './notificationRoutes.js';
import reportRoutes from './reportRoutes.js';
import activityRoutes from './activityRoutes.js';
import knowledgeBaseRoutes from './knowledgeBaseRoutes.js';
import settingsRoutes from './settingsRoutes.js';
import searchRoutes from './searchRoutes.js';
import savedViewRoutes from './savedViewRoutes.js';
import aiRoutes from './aiRoutes.js';
import rbacRoutes from './rbacRoutes.js';
import monitoringRoutes from './monitoringRoutes.js';
import emailRoutes from './emailRoutes.js';
import helpTicketRoutes from './helpTicketRoutes.js';

const router = Router();

function hasValidAuthToken(req) {
  const auth = req.headers.authorization;
  if (!auth?.startsWith('Bearer ')) return false;
  try {
    jwt.verify(auth.split(' ')[1], getJwtSecret());
    return true;
  } catch {
    return false;
  }
}

router.get('/health', async (req, res) => {
  const mongoConnected = isMongoConnected();

  // Unauthenticated callers receive only minimal availability status (no stack/DB/SMTP/Ollama/infra details)
  if (!hasValidAuthToken(req)) {
    return res.status(mongoConnected ? 200 : 503).json({
      success: mongoConnected,
      status: mongoConnected ? 'operational' : 'unavailable',
      message: mongoConnected ? 'Service operational' : 'Service unavailable',
      timestamp: new Date().toISOString(),
    });
  }

  const dbHealth = getDbHealth();
  const [ollama, mailerConfigured, integrationsCount] = await Promise.all([
    checkOllamaStatus().catch(() => ({ available: false, modelReady: false })),
    isMailerConfigured().catch(() => false),
    mongoConnected ? EmailIntegration.countDocuments({ isActive: true }).catch(() => 0) : Promise.resolve(0),
  ]);
  const mailerStatus = getMailerStatus();
  const scheduler = getEmailSchedulerStatus();

  return res.status(mongoConnected ? 200 : 503).json({
    success: mongoConnected,
    message: mongoConnected ? 'Sage X3 Desk API is operational' : 'Local database unavailable',
    backend: {
      status: 'operational',
      runtime: process.env.VERCEL ? 'vercel-serverless' : 'node-local',
      uptime: Math.floor(process.uptime()),
    },
    mongo: dbHealth,
    ollama,
    mailer: {
      configured: mailerConfigured,
      hasPassword: Boolean(mailerStatus.hasPassword),
    },
    emailScheduler: {
      active: scheduler.active,
      queueLength: scheduler.queueLength,
      integrationsCount,
    },
    uptime: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

router.use('/auth', authRoutes);
router.use('/clients', clientRoutes);
router.use('/tickets', ticketRoutes);
router.use('/tasks', taskRoutes);
router.use('/users', userRoutes);
router.use('/projects', projectRoutes);
router.use('/deployments', deploymentRoutes);
router.use('/comments', commentRoutes);
router.use('/attachments', attachmentRoutes);
router.use('/time-logs', timeLogRoutes);
router.use('/notifications', notificationRoutes);
router.use('/reports', reportRoutes);
router.use('/activity-logs', activityRoutes);
router.use('/knowledge-base', knowledgeBaseRoutes);
router.use('/settings', settingsRoutes);
router.use('/search', searchRoutes);
router.use('/views', savedViewRoutes);
router.use('/ai', aiRoutes);
router.use('/rbac', rbacRoutes);
router.use('/monitoring', monitoringRoutes);
router.use('/email', emailRoutes);
router.use('/help-tickets', helpTicketRoutes);

export default router;
