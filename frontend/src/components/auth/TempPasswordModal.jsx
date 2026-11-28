import { useEffect, useRef, useState } from 'react';
import { KeyRound, Lock, Eye, EyeOff, AlertTriangle } from 'lucide-react';
import api, { getApiError } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import Button from '../ui/Button';

export default function TempPasswordModal() {
  const { user, setUser } = useAuth();
  const { addToast } = useToast();
  const [open, setOpen] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [saving, setSaving] = useState(false);
  const notifiedRef = useRef(false);

  useEffect(() => {
    if (user?.mustChangePassword) {
      setOpen(true);
      if (!notifiedRef.current) {
        notifiedRef.current = true;
        addToast(
          'Seems you logged in with a temporary password — please change your password now.',
          'warning',
          7000
        );
      }
    } else {
      setOpen(false);
      notifiedRef.current = false;
    }
  }, [user?.mustChangePassword, addToast]);

  if (!user?.mustChangePassword) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      addToast('New password must be at least 6 characters', 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      addToast('Passwords do not match', 'error');
      return;
    }
    setSaving(true);
    try {
      const { data } = await api.post('/auth/change-password', { newPassword });
      if (data?.data?.user) {
        setUser(data.data.user);
      } else {
        setUser((prev) => (prev ? { ...prev, mustChangePassword: false } : prev));
      }
      addToast('Password updated! Your account is now secured with your new password.', 'success');
      setNewPassword('');
      setConfirmPassword('');
      setOpen(false);
    } catch (err) {
      addToast(getApiError(err, 'Failed to update password'), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {/* Persistent Top Alert Banner if modal was minimized */}
      {!open && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900 shadow-lg dark:border-amber-700/60 dark:bg-amber-950/90 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
          <span>Seems you logged in with a temporary password — change your password now.</span>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="rounded-lg bg-amber-600 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-700"
          >
            Change Password
          </button>
        </div>
      )}

      {/* Modal */}
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start gap-3 mb-4">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400">
                <KeyRound className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Temporary Password Detected
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Seems you logged in with a temporary password. Please set a new permanent password for your account now.
                </p>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  New Password
                </label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    type={showPass ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-10 text-sm dark:border-slate-700 dark:bg-slate-800"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Confirm New Password
                </label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    type={showPass ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded-lg px-3 py-2 text-xs font-medium text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                >
                  Remind me later
                </button>
                <Button type="submit" disabled={saving}>
                  {saving ? 'Updating…' : 'Set New Password'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

import { useEffect, useRef, useState } from 'react';
import { KeyRound, Lock, Eye, EyeOff, AlertTriangle } from 'lucide-react';
import api, { getApiError } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import Button from '../ui/Button';

export default function TempPasswordModal() {
  const { user, setUser } = useAuth();
  const { addToast } = useToast();
  const [open, setOpen] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [saving, setSaving] = useState(false);
  const notifiedRef = useRef(false);

  useEffect(() => {
    if (user?.mustChangePassword) {
      setOpen(true);
      if (!notifiedRef.current) {
        notifiedRef.current = true;
        addToast(
          'Seems you logged in with a temporary password — please change your password now.',
          'warning',
          7000
        );
      }
    } else {
      setOpen(false);
      notifiedRef.current = false;
    }
  }, [user?.mustChangePassword, addToast]);

  if (!user?.mustChangePassword) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      addToast('New password must be at least 6 characters', 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      addToast('Passwords do not match', 'error');
      return;
    }
    setSaving(true);
    try {
      const { data } = await api.post('/auth/change-password', { newPassword });
      if (data?.data?.user) {
        setUser(data.data.user);
      } else {
        setUser((prev) => (prev ? { ...prev, mustChangePassword: false } : prev));
      }
      addToast('Password updated! Your account is now secured with your new password.', 'success');
      setNewPassword('');
      setConfirmPassword('');
      setOpen(false);
    } catch (err) {
      addToast(getApiError(err, 'Failed to update password'), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {/* Persistent Top Alert Banner if modal was minimized */}
      {!open && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900 shadow-lg dark:border-amber-700/60 dark:bg-amber-950/90 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
          <span>Seems you logged in with a temporary password — change your password now.</span>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="rounded-lg bg-amber-600 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-700"
          >
            Change Password
          </button>
        </div>
      )}

      {/* Modal */}
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start gap-3 mb-4">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400">
                <KeyRound className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Temporary Password Detected
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Seems you logged in with a temporary password. Please set a new permanent password for your account now.
                </p>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  New Password
                </label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    type={showPass ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-10 text-sm dark:border-slate-700 dark:bg-slate-800"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Confirm New Password
                </label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    type={showPass ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded-lg px-3 py-2 text-xs font-medium text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                >
                  Remind me later
                </button>
                <Button type="submit" disabled={saving}>
                  {saving ? 'Updating…' : 'Set New Password'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

