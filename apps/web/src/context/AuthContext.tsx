import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { pausePushForSignOut } from '../services/push';
import { UserProfile, UserRole } from '../types';
import { demoProfiles, isDemoAuthEnabled } from './demoProfiles';
import { STAFF_ROLES } from '../config/roles';
import {
  LOCK_MINUTES,
  MAX_ATTEMPTS,
  checkLoginAllowed,
  clearFinanceUnlock,
  formatCountdown,
  recordLoginFailure,
  recordLoginSuccess,
} from '../services/security';

export interface SignUpInput {
  email: string;
  password: string;
  fullName: string;
  phone?: string;
}

type AuthResult = { error: string | null };
/** A password sign-in result: how many tries are left, or how long the email is locked. */
export type SignInResult = AuthResult & { attemptsLeft?: number; lockedSeconds?: number };

export const lockedMessage = (seconds: number) =>
  `Too many wrong attempts. For your safety, sign-in for this email is locked. Try again in ${formatCountdown(seconds)}, or reset your password.`;

interface AuthContextType {
  user: User | null;
  profile: UserProfile | null;
  session: Session | null;
  loading: boolean;
  /** Why a signed-in user has no profile (shown on the Login page). */
  profileError: string | null;
  /** Email + password sign-in. 3 wrong passwords lock that email for 15 minutes. */
  signIn: (email: string, password: string) => Promise<SignInResult>;
  /** Sign in or sign up with a Google account (Supabase OAuth). New users start as members. */
  signInWithGoogle: () => Promise<AuthResult>;
  signUp: (input: SignUpInput) => Promise<AuthResult & { needsConfirmation: boolean }>;
  resetPassword: (email: string) => Promise<AuthResult>;
  updatePassword: (password: string) => Promise<AuthResult>;
  /** Dev-only: impersonate a role without a Supabase account. No-op in production builds. */
  loginDemoUser: (role: UserRole) => void;
  logout: () => Promise<void>;
  /** Re-reads the signed-in user's profile (after editing it). */
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const DEMO_ROLE_KEY = 'rv_demo_role';

function readDemoRole(): UserRole | null {
  if (!isDemoAuthEnabled()) return null;
  try {
    const role = localStorage.getItem(DEMO_ROLE_KEY) as UserRole | null;
    return role && role in demoProfiles ? role : null;
  } catch {
    return null;
  }
}

/** Where a signed-in user lands by default, based on their role. */
export function homePathForRole(role: UserRole): string {
  if (role === 'trainer') return '/trainer/dashboard';
  if (STAFF_ROLES.includes(role)) return '/admin/dashboard';
  return '/portal/dashboard';
}

async function fetchProfile(userId: string): Promise<UserProfile | null> {
  const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
  if (error) {
    console.error('Failed to load profile', error.message);
    return null;
  }
  return (data as UserProfile | null) ?? null;
}

/**
 * A signed-in user with no profile row (e.g. first Google sign-in where the
 * sign-up trigger skipped it) gets one created as a member by the database.
 */
async function ensureProfile(userId: string): Promise<{ profile: UserProfile | null; error: string | null }> {
  const { error } = await supabase.rpc('ensure_my_profile');
  if (error) {
    const msg = error.message ?? '';
    if (/ensure_my_profile|schema cache|does not exist/i.test(msg)) {
      return { profile: null, error: 'Your account was created, but the gym database needs its latest update (migration 08) before you can sign in. Please contact the gym.' };
    }
    return { profile: null, error: msg || 'Could not set up your member profile. Please contact the front desk.' };
  }
  return { profile: await fetchProfile(userId), error: null };
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [demoRole, setDemoRole] = useState<UserRole | null>(readDemoRole);
  const [loading, setLoading] = useState(true);
  const [profileError, setProfileError] = useState<string | null>(null);
  // Guards against out-of-order profile responses when the session changes quickly.
  const latestUserId = useRef<string | null>(null);

  const applySession = useCallback(async (next: Session | null) => {
    setSession(next);
    const userId = next?.user.id ?? null;
    latestUserId.current = userId;
    if (!userId) {
      setProfile(null);
      setProfileError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    let loaded = await fetchProfile(userId);
    let problem: string | null = null;
    if (!loaded && latestUserId.current === userId) {
      ({ profile: loaded, error: problem } = await ensureProfile(userId));
    }
    if (latestUserId.current !== userId) return;
    setProfile(loaded);
    setProfileError(loaded ? null : problem ?? 'Your account has no member profile yet. Please contact the front desk.');
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;

    supabase.auth.getSession().then(({ data }) => {
      if (active) applySession(data.session);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === 'INITIAL_SESSION') return; // handled by getSession above
      // Defer: awaiting Supabase calls inside this callback can deadlock the auth client.
      setTimeout(() => {
        if (active) applySession(next);
      }, 0);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [applySession]);

  const signInWithGoogle = async (): Promise<AuthResult> => {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/login` },
    });
    return { error: error?.message ?? null };
  };

  const signIn = async (email: string, password: string): Promise<SignInResult> => {
    const key = email.trim().toLowerCase();
    const gate = await checkLoginAllowed(key);
    if (gate.lockedSeconds > 0) return { error: lockedMessage(gate.lockedSeconds), attemptsLeft: 0, lockedSeconds: gate.lockedSeconds };

    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (!error) {
      void recordLoginSuccess().catch(() => undefined);
      return { error: null };
    }
    // Only a wrong email / password counts, not a network problem or an unconfirmed email.
    if (!/invalid login credentials/i.test(error.message)) return { error: error.message };
    const after = await recordLoginFailure(key);
    if (!after) return { error: error.message };
    if (after.lockedSeconds > 0) return { error: lockedMessage(after.lockedSeconds), attemptsLeft: 0, lockedSeconds: after.lockedSeconds };
    const left = after.attemptsLeft;
    return {
      error: `Wrong email or password. ${left} attempt${left === 1 ? '' : 's'} left before sign-in is locked for ${LOCK_MINUTES} minutes.`,
      attemptsLeft: Math.min(left, MAX_ATTEMPTS),
    };
  };

  const signUp = async ({ email, password, fullName, phone }: SignUpInput) => {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { full_name: fullName, phone },
        emailRedirectTo: `${window.location.origin}/login`,
      },
    });

    let errorMsg = error?.message ?? null;
    if (errorMsg) {
      const lower = errorMsg.toLowerCase();
      if (lower.includes('profiles_phone_key')) {
        errorMsg = 'This phone number is already registered to an account. Please sign in or use another number.';
      } else if (lower.includes('database error saving new user') || lower.includes('duplicate key')) {
        errorMsg = 'An account with this email or phone number already exists. Please sign in.';
      }
    }

    return { error: errorMsg, needsConfirmation: !error && !data.session };
  };

  const resetPassword = async (email: string): Promise<AuthResult> => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    return { error: error?.message ?? null };
  };

  const updatePassword = async (password: string): Promise<AuthResult> => {
    const { error } = await supabase.auth.updateUser({ password });
    return { error: error?.message ?? null };
  };

  const refreshProfile = async () => {
    const userId = latestUserId.current;
    if (!userId) return;
    const loaded = await fetchProfile(userId);
    if (latestUserId.current === userId && loaded) setProfile(loaded);
  };

  const loginDemoUser = (role: UserRole) => {
    if (!isDemoAuthEnabled()) return;
    try {
      localStorage.setItem(DEMO_ROLE_KEY, role);
    } catch {
      // ignore storage failures; the demo role still applies for this tab
    }
    setDemoRole(role);
  };

  const logout = async () => {
    try {
      localStorage.removeItem(DEMO_ROLE_KEY);
    } catch {
      // ignore
    }
    setDemoRole(null);
    clearFinanceUnlock();
    await pausePushForSignOut();
    await supabase.auth.signOut();
    latestUserId.current = null;
    setSession(null);
    setProfile(null);
    setProfileError(null);
  };

  const effectiveProfile = profile ?? (demoRole && isDemoAuthEnabled() ? demoProfiles[demoRole] : null);

  return (
    <AuthContext.Provider
      value={{
        user: session?.user ?? null,
        profile: effectiveProfile,
        session,
        loading,
        profileError,
        signIn,
        signInWithGoogle,
        signUp,
        resetPassword,
        updatePassword,
        loginDemoUser,
        logout,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};

/** Like useAuth, but returns null outside an AuthProvider (public components rendered on their own). */
export const useOptionalAuth = () => useContext(AuthContext) ?? null;
