import { useEffect, useState } from 'react';
import { ChefHat, Loader, AlertCircle, Mail, Lock, UserPlus, LogIn, KeyRound } from 'lucide-react';
import { useAuth } from '../lib/auth';

type AuthMode = 'signin' | 'signup' | 'reset-request' | 'reset-password';
type RecoveryStatus = 'processing' | 'ready' | 'invalid';

interface AuthPageProps {
  recoveryStatus?: RecoveryStatus;
  recoveryError?: string | null;
}

export default function AuthPage({ recoveryStatus, recoveryError = null }: AuthPageProps) {
  const { signIn, signUp, requestPasswordReset, updatePassword } = useAuth();
  const [mode, setMode] = useState<AuthMode>(recoveryStatus === 'ready' ? 'reset-password' : recoveryStatus === 'invalid' ? 'reset-request' : 'signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [accountCreated, setAccountCreated] = useState(false);
  const [resetSent, setResetSent] = useState(false);

  useEffect(() => {
    if (recoveryStatus === 'ready') setMode('reset-password');
    if (recoveryStatus === 'invalid') setMode('reset-request');
  }, [recoveryStatus]);

  function chooseMode(nextMode: AuthMode) {
    setMode(nextMode);
    setError(null);
    setAccountCreated(false);
    setResetSent(false);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setAccountCreated(false);
    setResetSent(false);
    setLoading(true);

    if (mode === 'signin') {
      const result = await signIn(email, password);
      if (result.error) setError(result.error);
    } else if (mode === 'signup') {
      const result = await signUp(email, password);
      if (result.error) setError(result.error);
      else if (result.needsInvitation) setAccountCreated(true);
    } else if (mode === 'reset-request') {
      const result = await requestPasswordReset(email);
      if (result.error) setError(result.error);
      else setResetSent(true);
    } else {
      const result = await updatePassword(password);
      if (result.error) setError(result.error);
      else setResetSent(true);
    }
    setLoading(false);
  }

  const isResetRequest = mode === 'reset-request';
  const isResetPassword = mode === 'reset-password';
  const displayError = error ?? recoveryError;
  const title = isResetRequest ? 'Reset your password' : isResetPassword ? 'Choose a new password' : mode === 'signin' ? 'Welcome back' : 'Create your account';

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-50 to-slate-100 px-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-2 mb-2">
            <div className="w-10 h-10 rounded-xl bg-rose-500 flex items-center justify-center">
              <ChefHat size={22} className="text-white" />
            </div>
            <span className="text-xl font-bold text-slate-900">Pleese</span>
          </div>
          <p className="text-sm text-slate-500">Product Platform</p>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6">
          {!recoveryStatus && !isResetRequest && !isResetPassword && (
            <div className="flex gap-1 p-1 bg-slate-100 rounded-lg mb-5">
              <button onClick={() => chooseMode('signin')} className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-md text-sm font-semibold transition-all ${mode === 'signin' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>
                <LogIn size={14} /> Sign in
              </button>
              <button onClick={() => chooseMode('signup')} className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-md text-sm font-semibold transition-all ${mode === 'signup' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>
                <UserPlus size={14} /> Create account
              </button>
            </div>
          )}

          <h2 className="text-lg font-bold text-slate-900 mb-4">{title}</h2>

          {accountCreated && (
            <div className="mb-4 p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
              <p className="font-semibold mb-1">Account created — workspace membership required</p>
              <p>Your account has been created, but it is not linked to any workspace. Ask the workspace owner to invite you.</p>
            </div>
          )}

          {resetSent && (
            <div className="mb-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
              {isResetPassword ? 'Your password has been updated. You can now sign in.' : 'If an account exists for that email, a password-reset link has been sent.'}
            </div>
          )}

          {displayError && (
            <div className="mb-4 flex items-start gap-2 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              <AlertCircle size={15} className="shrink-0 mt-0.5" />
              {displayError}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {!isResetPassword && (
              <div>
                <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Email</label>
                <div className="relative mt-1">
                  <Mail size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input type="email" required value={email} onChange={e => setEmail(e.target.value)} className="input pl-9" placeholder="you@pleese.co.uk" />
                </div>
              </div>
            )}
            {!isResetRequest && (
              <div>
                <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider">{isResetPassword ? 'New password' : 'Password'}</label>
                <div className="relative mt-1">
                  <Lock size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input type="password" required minLength={6} value={password} onChange={e => setPassword(e.target.value)} className="input pl-9" placeholder="At least 6 characters" />
                </div>
              </div>
            )}
            <button type="submit" disabled={loading} className="btn-primary w-full h-10 text-sm">
              {loading ? <><Loader size={14} className="animate-spin" /> Please wait…</> : isResetRequest ? 'Send reset link' : isResetPassword ? 'Set new password' : mode === 'signin' ? 'Sign in' : 'Create account'}
            </button>
          </form>

          {!recoveryStatus && !isResetRequest && !isResetPassword && mode === 'signin' && (
            <button onClick={() => chooseMode('reset-request')} className="mt-4 w-full flex items-center justify-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800 transition-colors">
              <KeyRound size={13} /> Forgot password?
            </button>
          )}
          {(isResetRequest || isResetPassword) && (
            <button onClick={() => chooseMode('signin')} className="mt-4 w-full text-xs font-semibold text-slate-500 hover:text-slate-800 transition-colors">
              Back to sign in
            </button>
          )}
          {!recoveryStatus && !isResetRequest && !isResetPassword && (
            <p className="text-xs text-slate-400 text-center mt-4">New accounts require an invitation from the workspace owner.</p>
          )}
        </div>
      </div>
    </div>
  );
}
