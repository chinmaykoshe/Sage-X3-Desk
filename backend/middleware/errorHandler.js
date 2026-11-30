import AppError from '../utils/AppError.js';
import { recordSystemLog } from '../services/auditService.js';

export const notFoundHandler = (req, res, next) => {
  next(new AppError(`Route not found: ${req.method} ${req.originalUrl}`, 404));
};

export const errorHandler = (err, req, res, next) => {
  let statusCode = err.statusCode || 500;
  let message = err.message || 'Internal Server Error';
  let details = err.details || undefined;

  if (err.name === 'CastError') {
    statusCode = 400;
    message = `Invalid ${err.path}: ${err.value}`;
  } else if (err.code === 11000) {
    statusCode = 409;
    const fields = Object.keys(err.keyPattern || {});
    const friendlyMap = {
      email: 'An account with this email address already exists.',
      employeeId: 'This Employee ID is already assigned.',
      name: 'A record with this name already exists.',
      clientId: 'Generated Client ID already exists. Please retry.',
      projectId: 'Generated Project ID already exists. Please retry.',
      ticketId: 'Generated Ticket ID already exists. Please retry.',
      taskId: 'Generated Task ID already exists. Please retry.',
      deploymentId: 'Generated Deployment ID already exists. Please retry.',
      helpTicketId: 'Generated Help Ticket ID already exists. Please retry.',
      articleId: 'Generated Article ID already exists. Please retry.',
    };
    const primary = fields[0];
    message = friendlyMap[primary] || `Duplicate value for ${fields.join(', ')}`;
  } else if (err.name === 'ValidationError') {
    statusCode = 400;
    message = Object.values(err.errors)
      .map((e) => e.message)
      .join(', ');
  } else if (err.name === 'MulterError') {
    statusCode = 400;
    message = `File upload error: ${err.message}`;
  }

  if (process.env.NODE_ENV !== 'production' && statusCode >= 500) {
    console.error('[ERROR]', err);
  }

  // Record API, auth, DB, and server errors safely (skip noisy 404 probes)
  if (statusCode !== 404) {
    const category =
      statusCode === 401 || statusCode === 403
        ? 'auth_failure'
        : statusCode === 400 || err.name === 'ValidationError'
          ? 'validation'
          : err.name?.includes('Mongo')
            ? 'database'
            : statusCode >= 500
              ? 'api_error'
              : 'application';
    recordSystemLog({
      severity: statusCode >= 500 ? 'error' : statusCode === 401 || statusCode === 403 ? 'security' : 'warn',
      category,
      endpoint: req.originalUrl,
      method: req.method,
      httpStatus: statusCode,
      employeeId: req.user?._id || null,
      module: req.originalUrl.split('/')[2] || 'api',
      message,
      stackTrace: statusCode >= 500 ? err.stack : '',
    });
  }

  const clientMessage =
    process.env.NODE_ENV === 'production' && statusCode >= 500
      ? 'An internal server error occurred. Please try again later.'
      : message;

  res.status(statusCode).json({
    success: false,
    message: clientMessage,
    ...(details && !(process.env.NODE_ENV === 'production' && statusCode >= 500) ? { details } : {}),
  });
};
