import { createContext, useContext, useState, useEffect, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from './supabase';

// Password-reset emails return to whichever domain the app is running on
// (e.g. your Vercel subdomain). Add this URL under Supabase → Authentication →
// URL Configuration → Redirect URLs.
export const PRODUCTION_RECOVERY_CALLBACK = `${window.location.origin}/auth/callback`;

type RecoveryStatus = 'none' | 'processing' | 'ready' | 'invalid';

function isRecoveryCallback() {
  const hashParams = new URLSearchParams(window.location.hash.slice(1));
  return window.location.pathname === '/auth/callback' || hashParams.get('type') === 'recovery' || Boolean(hashParams.get('access_token'));
}

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  loading: boolean;
  businessId: string | null;
  workspaceRole: string | null;
  needsOwnerSetup: boolean;
  recoveryStatus: RecoveryStatus;
  recoveryError: string | null;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signUp: (email: string, password: string) => Promise<{ error: string | null; needsInvitation: boolean }>;
  requestPasswordReset: (email: string) => Promise<{ error: string | null }>;
  updatePassword: (password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  refreshWorkspace: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [businessId, setBusinessId] = useState<string | null>(null);
  const [workspaceRole, setWorkspaceRole] = useState<string | null>(null);
  const [needsOwnerSetup, setNeedsOwnerSetup] = useState(false);
  const [recoveryStatus, setRecoveryStatus] = useState<RecoveryStatus>(() => isRecoveryCallback() ? 'processing' : 'none');
  const [recoveryError, setRecoveryError] = useState<string | null>(null);

  async function loadWorkspace(userId: string) {
    const { data, error } = await supabase
      .from('workspace_members')
      .select('business_id, role')
      .eq('user_id', userId)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();

    if (error || !data) {
      // Signed in but not a member. Non-members cannot read the businesses
      // table, so ask the server whether the workspace still needs its owner.
      const { data: needsOwner } = await supabase.rpc('workspace_needs_owner');
      setBusinessId(null);
      setWorkspaceRole(null);
      setNeedsOwnerSetup(Boolean(needsOwner));
      return;
    }

    setBusinessId(data.business_id);
    setWorkspaceRole(data.role);
    setNeedsOwnerSetup(false);
  }

  async function refreshWorkspace() {
    if (user) await loadWorkspace(user.id);
  }

  useEffect(() => {
    let mounted = true;

    supabase.auth.getSession().then(({ data: { session: s } }) => {
      if (!mounted) return;
      if (isRecoveryCallback()) {
        if (s?.user) {
          setRecoveryStatus('ready');
        } else {
          setRecoveryStatus('invalid');
          setRecoveryError('This password-reset link is expired or invalid. Request a new link and try again.');
          window.history.replaceState({}, document.title, '/auth/callback');
        }
      }
      setSession(s);
      setUser(s?.user ?? null);
      if (s?.user) {
        loadWorkspace(s.user.id).finally(() => mounted && setLoading(false));
      } else {
        setLoading(false);
      }
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, s) => {
      (async () => {
        if (event === 'PASSWORD_RECOVERY') {
          if (s?.user) {
            setRecoveryStatus('ready');
            setRecoveryError(null);
          } else {
            setRecoveryStatus('invalid');
            setRecoveryError('This password-reset link is expired or invalid. Request a new link and try again.');
            window.history.replaceState({}, document.title, '/auth/callback');
          }
        }
        setSession(s);
        setUser(s?.user ?? null);
        if (s?.user) {
          await loadWorkspace(s.user.id);
        } else {
          setBusinessId(null);
          setWorkspaceRole(null);
          setNeedsOwnerSetup(false);
        }
        setLoading(false);
      })();
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  async function signIn(email: string, password: string) {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error: error?.message ?? null };
  }

  async function signUp(email: string, password: string) {
    const { error } = await supabase.auth.signUp({ email, password });
    if (error) return { error: error.message, needsInvitation: false };
    return { error: null, needsInvitation: true };
  }

  async function requestPasswordReset(email: string) {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: PRODUCTION_RECOVERY_CALLBACK,
    });
    return { error: error?.message ?? null };
  }

  async function updatePassword(password: string) {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) return { error: error.message };
    await supabase.auth.signOut({ scope: 'local' });
    setRecoveryStatus('none');
    setRecoveryError(null);
    window.history.replaceState({}, document.title, '/');
    return { error: null };
  }

  async function signOut() {
    await supabase.auth.signOut();
    setBusinessId(null);
    setWorkspaceRole(null);
    setNeedsOwnerSetup(false);
  }

  // When user is logged in but has no workspace membership, businessId stays null
  // and the app shows the owner-setup or invitation-needed screen instead of data
  return (
    <AuthContext.Provider value={{
      session, user, loading,
      businessId,
      workspaceRole,
      needsOwnerSetup,
      recoveryStatus,
      recoveryError,
      signIn, signUp, requestPasswordReset, updatePassword, signOut, refreshWorkspace,
    }}>
      {children}
    </AuthContext.Provider>
  );
}
