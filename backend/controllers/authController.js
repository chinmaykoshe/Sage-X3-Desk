import User from '../../db/models/User.js';
import PasswordResetRequest from '../../db/models/PasswordResetRequest.js';
import SignupVerification from '../../db/models/SignupVerification.js';
import { getNextSequence } from '../../db/models/Counter.js';
import { ROLES } from '../config/constants.js';
import AppError from '../utils/AppError.js';
import asyncHandler from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/response.js';
import { signToken } from '../middleware/auth.js';
import { recordActivity } from '../services/activityService.js';
import { getEffectivePermissions } from '../services/rbacService.js';
import { recordAudit, recordSystemLog } from '../services/auditService.js';
import { sendEmailNotification, isMailerConfigured } from '../utils/email.js';
import {
  getVerifyEmailTemplate,
  getWelcomeActivatedTemplate,
  getLoginAlertTemplate,
  getPasswordResetTemplate,
} from '../utils/emailTemplates.js';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';

// ─── Helpers ────────────────────────────────────────────────────────────────
function sha256(str) {
  return crypto.createHash('sha256').update(str).digest('hex');
}

function generate4DigitCode() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

function generateTempPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let part = '';
  for (let i = 0; i < 6; i++) {
    part += chars[crypto.randomInt(0, chars.length)];
  }
  return `X3-${part}`;
}

function generateResetToken() {
  return crypto.randomBytes(32).toString('hex');
}

function getClientOrigin(req) {
  const origin = req.get('origin');
  if (origin) return origin.replace(/\/+$/, '');
  const referer = req.get('referer');
  if (referer) {
    try {
      return new URL(referer).origin;
    } catch {
      // ignore invalid referer
    }
  }
  return process.env.CLIENT_URL?.split(',')[0]?.trim() || 'http://localhost:5174';
}

// ─── Existing: login ─────────────────────────────────────────────────────────
export const login = asyncHandler(async (req, res) => {
  const { email, password } = req.validatedBody;
  const user = await User.findOne({ email: email.toLowerCase(), isDeleted: false }).select('+password +tempPasswordHash');

  let matchedNormal = false;
  let loggedInWithTempPassword = false;
  let tempExpired = false;

  if (user) {
    matchedNormal = await user.comparePassword(password);
    if (!matchedNormal) {
      const tempRes = await user.compareTempPassword(password);
      loggedInWithTempPassword = tempRes.valid;
      tempExpired = tempRes.expired;
    }
  }

  if (!user || (!matchedNormal && !loggedInWithTempPassword)) {
    await recordSystemLog({
      severity: 'security',
      category: 'auth_failure',
      endpoint: '/api/auth/login',
      method: 'POST',
      httpStatus: 401,
      module: 'auth',
      message: tempExpired
        ? `Expired temporary password login attempt for ${email.toLowerCase()}`
        : `Failed login attempt for ${email.toLowerCase()}`,
    });
    await recordAudit({
      actorId: user?._id || null,
      action: 'LOGIN_FAILED',
      recordType: 'User',
      recordRef: email.toLowerCase(),
      module: 'auth',
      result: 'FAILED',
    });
    if (tempExpired) {
      throw new AppError('Your temporary password has expired (10-minute limit). Please request a new one.', 401);
    }
    throw new AppError('Invalid email or password.', 401);
  }

  // Block pending (unverified) users
  if (user.status === 'Pending') {
    throw new AppError('Please verify your email first. Check your inbox for the 4-digit verification code.', 403);
  }
  if (user.status === 'Inactive') {
    throw new AppError('Your account is inactive. Please contact an administrator.', 403);
  }

  if (loggedInWithTempPassword && !user.mustChangePassword) {
    user.mustChangePassword = true;
    await user.save();
  } else if (matchedNormal && user.mustChangePassword) {
    user.mustChangePassword = false;
    user.tempPasswordHash = null;
    user.tempPasswordExpiresAt = null;
    await user.save();
  }

  const token = signToken(user._id);
  const safeUser = user.toJSON();
  safeUser.effectivePermissions = await getEffectivePermissions(user);
  safeUser.loggedInWithTempPassword = loggedInWithTempPassword;

  await recordAudit({
    actorId: user._id,
    action: 'USER_LOGIN',
    recordType: 'User',
    recordId: user._id,
    recordRef: user.employeeId || user.email,
    module: 'auth',
    result: 'SUCCESS',
  });

  // Non-blocking Security Alert: New Sign-In Detected
  const clientUrl = getClientOrigin(req);
  const rawIp = req.ip || req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '127.0.0.1';
  const ipAddress = String(rawIp).split(',')[0].trim().replace(/^::ffff:/, '');
  const userAgent = req.headers['user-agent'] || 'Desktop Browser';
  const timestamp = new Date().toLocaleString('en-US', {
    dateStyle: 'full',
    timeStyle: 'medium',
    timeZone: 'Asia/Kolkata',
  });

  sendEmailNotification({
    to: user.email,
    subject: 'Security Alert: New sign-in to your Sage X3 Desk account',
    html: getLoginAlertTemplate({
      fullName: user.fullName,
      email: user.email,
      timestamp,
      ipAddress,
      userAgent,
      resetPasswordUrl: `${clientUrl}/reset-password`,
      clientUrl,
    }),
    text: `New sign-in detected on your Sage X3 Desk account (${user.email}) at ${timestamp} from IP ${ipAddress}. If this wasn't you, reset your password immediately at ${clientUrl}/reset-password`,
  }).catch(() => { });

  return sendSuccess(res, { token, user: safeUser }, 'Logged in successfully');
});

// ─── Existing: register ───────────────────────────────────────────────────────
export const register = asyncHandler(async (req, res) => {
  const { fullName, email, password, contactNumber, designation, department } = req.validatedBody;
  const normalizedEmail = email.toLowerCase().trim();
  const existing = await User.findOne({ email: normalizedEmail });

  const mailerReady = await isMailerConfigured();

  if (existing) {
    // If account was left unverified (Pending), allow re-registering / resending OTP instead of trapping them with 409
    if (existing.status === 'Pending' && !existing.isDeleted && mailerReady) {
      existing.fullName = fullName;
      existing.password = password;
      if (contactNumber !== undefined) existing.contactNumber = contactNumber;
      if (designation) existing.designation = designation;
      if (department) existing.department = department;
      await existing.save();

      const clientUrl = getClientOrigin(req);
      const code = generate4DigitCode();
      await SignupVerification.findOneAndDelete({ email: normalizedEmail });
      await SignupVerification.create({
        email: normalizedEmail,
        codeHash: sha256(code),
        expiresAt: new Date(Date.now() + 15 * 60 * 1000),
      });
      const mailRes = await sendEmailNotification({
        to: normalizedEmail,
        subject: 'Verify your Sage X3 Desk account',
        html: getVerifyEmailTemplate({ fullName, code, expiresInMinutes: 15, clientUrl }),
        text: `Your Sage X3 Desk verification code is: ${code}. It expires in 15 minutes.`,
      });
      if (!mailRes.sent) {
        throw new AppError(`Could not send verification email (${mailRes.reason || 'SMTP not configured'}). Please check Mailer settings.`, 422);
      }
      return sendSuccess(
        res,
        { pending: true, email: existing.email, message: 'Check your email for a 4-digit verification code.' },
        'Verification code sent — please verify your email',
        200
      );
    }
    throw new AppError('An account with this email already exists.', 409);
  }

  let employeeId = await getNextSequence('employee', 'EMP', 101);
  while (await User.exists({ employeeId })) {
    employeeId = await getNextSequence('employee', 'EMP', 101);
  }

  const user = await User.create({
    employeeId,
    fullName,
    email: normalizedEmail,
    password,
    contactNumber,
    designation,
    department,
    role: ROLES.DEVELOPER,
    status: mailerReady ? 'Pending' : 'Active',
    emailVerified: !mailerReady,
  });

  await recordActivity({
    actor: user._id,
    action: 'USER_REGISTERED',
    entityType: 'user',
    entityId: user._id,
    entityRef: user.employeeId,
    summary: `${user.fullName} registered as ${user.designation}`,
  });

  if (mailerReady) {
    // Send verification code with Sage X3 Desk branded UI template
    const clientUrl = getClientOrigin(req);
    const code = generate4DigitCode();
    await SignupVerification.findOneAndDelete({ email: normalizedEmail });
    await SignupVerification.create({
      email: normalizedEmail,
      codeHash: sha256(code),
      expiresAt: new Date(Date.now() + 15 * 60 * 1000),
    });
    const mailRes = await sendEmailNotification({
      to: normalizedEmail,
      subject: 'Verify your Sage X3 Desk account',
      html: getVerifyEmailTemplate({
        fullName,
        code,
        expiresInMinutes: 15,
        clientUrl,
      }),
      text: `Your Sage X3 Desk verification code is: ${code}. It expires in 15 minutes.`,
    });
    if (!mailRes.sent) {
      // Roll back Pending user & verification so they aren't stuck in unverified state
      await SignupVerification.deleteOne({ email: normalizedEmail });
      await User.deleteOne({ _id: user._id });
      throw new AppError(`Registration email failed (${mailRes.reason || 'SMTP not configured'}). Please check Mailer settings.`, 422);
    }
    return sendSuccess(
      res,
      { pending: true, email: user.email, message: 'Check your email for a 4-digit verification code.' },
      'Registration started — please verify your email',
      201
    );
  }

  const token = signToken(user._id);
  return sendSuccess(res, { token, user }, 'Account registered successfully', 201);
});

// ─── Existing: getMe / updateProfile / logout ─────────────────────────────────
export const getMe = asyncHandler(async (req, res) => {
  const safeUser = req.user.toJSON ? req.user.toJSON() : { ...req.user };
  safeUser.effectivePermissions = req.effectivePermissions || (await getEffectivePermissions(req.user));
  return sendSuccess(res, safeUser, 'Current user fetched');
});

export const updateProfile = asyncHandler(async (req, res) => {
  const { fullName, contactNumber, designation, skills, preferences } = req.body;
  const user = await User.findById(req.user._id);
  if (!user) throw new AppError('User not found', 404);

  if (fullName) user.fullName = fullName;
  if (contactNumber !== undefined) user.contactNumber = contactNumber;
  if (designation) user.designation = designation;
  if (Array.isArray(skills)) user.skills = skills;
  if (preferences) {
    user.preferences = { ...user.preferences.toObject?.(), ...preferences };
  }

  await user.save();
  return sendSuccess(res, user, 'Profile updated successfully');
});

export const logout = asyncHandler(async (req, res) => {
  return sendSuccess(res, null, 'Logged out successfully');
});

// ─── NEW: Email verification ──────────────────────────────────────────────────
export const verifyEmail = asyncHandler(async (req, res) => {
  const { email, code } = req.validatedBody;
  const record = await SignupVerification.findOne({ email: email.toLowerCase() }).select('+codeHash');
  if (!record) throw new AppError('No pending verification for this email.', 404);
  if (record.expiresAt < new Date()) {
    await SignupVerification.deleteOne({ _id: record._id });
    throw new AppError('Verification code has expired. Please request a new one.', 410);
  }
  if (record.attempts >= 5) throw new AppError('Too many attempts. Please request a new code.', 429);

  if (record.codeHash !== sha256(code)) {
    record.attempts += 1;
    await record.save();
    throw new AppError(`Invalid code. ${5 - record.attempts} attempts remaining.`, 400);
  }

  // Activate user
  const user = await User.findOneAndUpdate(
    { email: email.toLowerCase() },
    { status: 'Active', emailVerified: true },
    { new: true }
  );
  if (!user) throw new AppError('User not found.', 404);

  await SignupVerification.deleteOne({ _id: record._id });

  // Send branded Welcome / Account Activated email
  const clientUrl = getClientOrigin(req);
  sendEmailNotification({
    to: user.email,
    subject: 'Welcome to Sage X3 Desk — Account Activated',
    html: getWelcomeActivatedTemplate({
      fullName: user.fullName,
      employeeId: user.employeeId,
      email: user.email,
      designation: user.designation,
      clientUrl,
    }),
    text: `Welcome to Sage X3 Desk, ${user.fullName}! Your account has been activated. Open workspace: ${clientUrl}`,
  }).catch(() => { });

  const token = signToken(user._id);
  const safeUser = user.toJSON();
  safeUser.effectivePermissions = await getEffectivePermissions(user);

  return sendSuccess(res, { token, user: safeUser }, 'Email verified — welcome to Sage X3 Desk!');
});

export const resendVerification = asyncHandler(async (req, res) => {
  const { email } = req.validatedBody;
  const user = await User.findOne({ email: email.toLowerCase(), isDeleted: false });
  if (!user) throw new AppError('No account found with this email.', 404);
  if (user.status !== 'Pending') return sendSuccess(res, {}, 'Account already verified.');

  const clientUrl = getClientOrigin(req);
  const code = generate4DigitCode();
  await SignupVerification.findOneAndDelete({ email: email.toLowerCase() });
  await SignupVerification.create({
    email: email.toLowerCase(),
    codeHash: sha256(code),
    expiresAt: new Date(Date.now() + 15 * 60 * 1000),
  });
  await sendEmailNotification({
    to: email.toLowerCase(),
    subject: 'Your new Sage X3 Desk verification code',
    html: getVerifyEmailTemplate({
      fullName: user.fullName,
      code,
      expiresInMinutes: 15,
      clientUrl,
    }),
    text: `Your new verification code is: ${code}. Expires in 15 minutes.`,
  });
  return sendSuccess(res, {}, 'Verification code resent. Check your inbox.');
});

// ─── NEW: Change password (authenticated — clears temp password flag) ─────────
export const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!newPassword || String(newPassword).length < 6) {
    throw new AppError('New password must be at least 6 characters.', 400);
  }

  const user = await User.findById(req.user._id).select('+password +tempPasswordHash');
  if (!user) throw new AppError('User not found.', 404);

  // If user is NOT in forced-change mode (mustChangePassword), verify currentPassword
  if (!user.mustChangePassword) {
    if (!currentPassword || !(await user.comparePassword(currentPassword))) {
      throw new AppError('Current password is incorrect.', 400);
    }
  } else if (currentPassword) {
    // If they supplied currentPassword while in forced-change mode, allow either normal or temp password
    const matchNormal = await user.comparePassword(currentPassword);
    const matchTemp = (await user.compareTempPassword(currentPassword)).valid;
    if (!matchNormal && !matchTemp) {
      throw new AppError('Current/temporary password does not match.', 400);
    }
  }

  user.password = newPassword;
  user.tempPasswordHash = null;
  user.tempPasswordExpiresAt = null;
  user.mustChangePassword = false;
  await user.save();

  await recordAudit({
    actorId: user._id,
    action: 'PASSWORD_CHANGED',
    recordType: 'User',
    recordId: user._id,
    recordRef: user.employeeId || user.email,
    module: 'auth',
    result: 'SUCCESS',
  });

  const safeUser = user.toJSON();
  safeUser.effectivePermissions = await getEffectivePermissions(user);
  return sendSuccess(res, { user: safeUser }, 'Password changed successfully!');
});

// ─── NEW: Forgot password (sends 10-min temporary password directly, no OTP/admin) ──
export const forgotPassword = asyncHandler(async (req, res) => {
  const { email } = req.validatedBody;
  const normalizedEmail = email.toLowerCase().trim();
  const user = await User.findOne({ email: normalizedEmail, isDeleted: false });
  if (!user) {
    throw new AppError('No account found with this email address.', 404);
  }
  if (user.status === 'Inactive') {
    throw new AppError('This account is inactive. Please contact an administrator.', 403);
  }
  {
    const tempPassword = generateTempPassword();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes
    const salt = await bcrypt.genSalt(10);

    const prevTempHash = user.tempPasswordHash;
    const prevTempExp = user.tempPasswordExpiresAt;
    const prevMustChange = user.mustChangePassword;

    user.tempPasswordHash = await bcrypt.hash(tempPassword, salt);
    user.tempPasswordExpiresAt = expiresAt;
    user.mustChangePassword = true;
    await user.save();

    const clientUrl = getClientOrigin(req);
    const loginUrl = `${clientUrl}/login?email=${encodeURIComponent(user.email)}`;

    const emailResult = await sendEmailNotification({
      to: user.email,
      subject: 'Your Sage X3 Desk Temporary Password (Valid 10 Min)',
      html: getPasswordResetTemplate({
        fullName: user.fullName,
        tempPassword,
        loginUrl,
        expiresInMinutes: 10,
        clientUrl,
      }),
      text: `Your temporary password for Sage X3 Desk is: ${tempPassword}\n\nIt is valid for 10 minutes. Sign in at ${loginUrl} and change your password after logging in.\n\nIf you did not request this, please ignore this email.`,
    });

    if (!emailResult.sent) {
      user.tempPasswordHash = prevTempHash || null;
      user.tempPasswordExpiresAt = prevTempExp || null;
      user.mustChangePassword = Boolean(prevMustChange);
      await user.save();
      throw new AppError(
        emailResult.reason === 'SMTP not configured'
          ? 'Password reset email is not configured. Please contact your administrator.'
          : 'Unable to send temporary password email right now. Please contact your administrator.',
        422
      );
    }

    await PasswordResetRequest.create({
      user: user._id,
      email: normalizedEmail,
      reason: 'Temporary password (10 min)',
      expiresAt,
      status: 'LINK_SENT',
      sentAt: new Date(),
      mailDelivery: emailResult,
    });
  }
  return sendSuccess(
    res,
    { sent: true },
    'If an account with that email exists, a 10-minute temporary password has been sent directly to your email.'
  );
});

// ─── NEW: Admin — list reset requests ────────────────────────────────────────
export const adminListResetRequests = asyncHandler(async (req, res) => {
  const requests = await PasswordResetRequest.find()
    .populate('user', 'fullName email employeeId role designation')
    .populate('handledBy', 'fullName')
    .sort({ createdAt: -1 })
    .lean();
  return sendSuccess(res, requests, 'Reset requests retrieved');
});

// ─── NEW: Admin — send temporary password ────────────────────────────────────
export const adminSendReset = asyncHandler(async (req, res) => {
  const { requestId } = req.params;
  const request = await PasswordResetRequest.findById(requestId).populate('user', 'fullName email');
  if (!request) throw new AppError('Reset request not found.', 404);
  if (!['PENDING_ADMIN', 'LINK_SENT'].includes(request.status)) {
    throw new AppError(`Cannot send temporary password for a request in status: ${request.status}`, 400);
  }

  const user = await User.findById(request.user._id);
  if (!user) throw new AppError('User not found.', 404);

  const tempPassword = generateTempPassword();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes
  const salt = await bcrypt.genSalt(10);

  user.tempPasswordHash = await bcrypt.hash(tempPassword, salt);
  user.tempPasswordExpiresAt = expiresAt;
  user.mustChangePassword = true;
  await user.save();

  request.expiresAt = expiresAt;
  request.status = 'LINK_SENT';
  request.handledBy = req.user._id;
  request.sentAt = new Date();
  await request.save();

  const clientUrl = getClientOrigin(req);
  const loginUrl = `${clientUrl}/login?email=${encodeURIComponent(user.email)}`;

  const emailResult = await sendEmailNotification({
    to: user.email,
    subject: 'Your Sage X3 Desk Temporary Password (Valid 10 Min)',
    html: getPasswordResetTemplate({
      fullName: user.fullName,
      tempPassword,
      loginUrl,
      expiresInMinutes: 10,
      clientUrl,
    }),
    text: `Your temporary password for Sage X3 Desk is: ${tempPassword}\n\nIt is valid for 10 minutes. Sign in at ${loginUrl} and change your password after logging in.`,
  });

  request.mailDelivery = emailResult;
  await request.save();

  return sendSuccess(res, { sent: true, emailResult }, '10-minute temporary password sent to user');
});

// ─── NEW: Admin — send temporary password directly for any user ──────────────
export const adminSendResetForUser = asyncHandler(async (req, res) => {
  const { userId } = req.params;
  const user = await User.findOne({ _id: userId, isDeleted: false });
  if (!user) throw new AppError('User not found.', 404);

  const tempPassword = generateTempPassword();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes
  const salt = await bcrypt.genSalt(10);

  user.tempPasswordHash = await bcrypt.hash(tempPassword, salt);
  user.tempPasswordExpiresAt = expiresAt;
  user.mustChangePassword = true;
  await user.save();

  const request = await PasswordResetRequest.create({
    user: user._id,
    email: user.email,
    reason: 'Temporary password initiated by Admin',
    status: 'LINK_SENT',
    expiresAt,
    handledBy: req.user._id,
    sentAt: new Date(),
  });

  const clientUrl = getClientOrigin(req);
  const loginUrl = `${clientUrl}/login?email=${encodeURIComponent(user.email)}`;

  const emailResult = await sendEmailNotification({
    to: user.email,
    subject: 'Your Sage X3 Desk Temporary Password (Valid 10 Min)',
    html: getPasswordResetTemplate({
      fullName: user.fullName,
      tempPassword,
      loginUrl,
      expiresInMinutes: 10,
      clientUrl,
    }),
    text: `Your temporary password for Sage X3 Desk is: ${tempPassword}\n\nIt is valid for 10 minutes. Sign in at ${loginUrl} and change your password after logging in.`,
  });

  request.mailDelivery = emailResult;
  await request.save();

  return sendSuccess(res, { sent: emailResult.sent, emailResult, email: user.email }, '10-minute temporary password sent');
});

// ─── NEW: Admin — reject reset request ───────────────────────────────────────
export const adminRejectReset = asyncHandler(async (req, res) => {
  const { requestId } = req.params;
  const { adminNote } = req.body;
  const request = await PasswordResetRequest.findById(requestId);
  if (!request) throw new AppError('Reset request not found.', 404);

  request.status = 'REJECTED';
  request.handledBy = req.user._id;
  request.adminNote = adminNote || '';
  await request.save();

  return sendSuccess(res, {}, 'Reset request rejected');
});

// ─── NEW: Reset password (token + code) ──────────────────────────────────────
export const resetPassword = asyncHandler(async (req, res) => {
  const { token, code, newPassword } = req.validatedBody;

  const tokenHash = sha256(token);
  const request = await PasswordResetRequest.findOne({
    resetTokenHash: tokenHash,
    status: 'LINK_SENT',
    expiresAt: { $gt: new Date() },
  })
    .select('+resetTokenHash +verificationCodeHash')
    .populate('user');

  if (!request) throw new AppError('Invalid or expired reset link. Please request a new one.', 400);
  if ((request.attempts || 0) >= 5) throw new AppError('Too many attempts. Please request a new reset link.', 429);

  if (request.verificationCodeHash !== sha256(code)) {
    request.attempts = (request.attempts || 0) + 1;
    await request.save();
    throw new AppError(`Invalid verification code. ${5 - request.attempts} attempts remaining.`, 400);
  }

  // Set new password
  const user = await User.findById(request.user._id).select('+password');
  if (!user) throw new AppError('User not found.', 404);
  user.password = newPassword;
  await user.save();

  // Mark completed
  request.status = 'COMPLETED';
  request.completedAt = new Date();
  await request.save();

  const token2 = signToken(user._id);
  const safeUser = user.toJSON();
  safeUser.effectivePermissions = await getEffectivePermissions(user);

  return sendSuccess(res, { token: token2, user: safeUser }, 'Password reset successfully. You are now logged in.');
});
