import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  GoogleAuthSessionProvider,
  useGoogleAuthSession,
} from '@qozara/google-auth/react';
import {
  quozenGoogleSessionStore,
  migrateLegacyQuozenSession,
} from '../lib/tokenStore';
import { quozen, resetQuozenStorage } from '../lib/storage';
import type { User } from '@quozen/core';

const USER_STORAGE_KEY = 'quozen_user_profile';
const LEGACY_TOKEN_KEY = 'quozen_access_token';

interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  token: string | null;
  login: () => void;
  logout: () => void;
}

const AuthContext = createContext<AuthState | undefined>(undefined);

function mapSessionUser(
  sessionUser?: { id?: string; email?: string; name?: string; picture?: string } | null
): User | null {
  if (!sessionUser?.email) return null;
  return {
    id: sessionUser.id || sessionUser.email,
    username: sessionUser.email,
    email: sessionUser.email,
    name: sessionUser.name || sessionUser.email,
    picture: sessionUser.picture,
  };
}

function readLegacyUser(): User | null {
  try {
    const savedUser = localStorage.getItem(USER_STORAGE_KEY);
    return savedUser ? (JSON.parse(savedUser) as User) : null;
  } catch {
    return null;
  }
}

function AuthBridge({ children }: { children: ReactNode }) {
  const {
    session,
    user: sessionUser,
    isLoading,
    getValidAccessToken,
    signInForDrive,
    signOut,
  } = useGoogleAuthSession();

  const token = useMemo(
    () => (session ? getValidAccessToken() : null),
    [session, getValidAccessToken]
  );

  const user = useMemo<User | null>(
    () => mapSessionUser(sessionUser) ?? (token ? readLegacyUser() : null),
    [sessionUser, token]
  );

  useEffect(() => {
    if (token && sessionUser?.email) {
      try {
        localStorage.setItem(LEGACY_TOKEN_KEY, token);
        const mapped = mapSessionUser(sessionUser);
        if (mapped) {
          localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(mapped));
        }
      } catch {
        // Ignore storage errors
      }
    } else if (!token) {
      try {
        localStorage.removeItem(LEGACY_TOKEN_KEY);
      } catch {
        // Ignore storage errors
      }
    }
  }, [sessionUser, token]);

  const logout = useCallback(() => {
    signOut();
    try {
      localStorage.removeItem(USER_STORAGE_KEY);
      localStorage.removeItem(LEGACY_TOKEN_KEY);
    } catch {
      // Ignore storage errors
    }
    void resetQuozenStorage();
  }, [signOut]);

  const login = useCallback(() => {
    void signInForDrive()
      .then(async (saved) => {
        const mapped = mapSessionUser(saved.user);
        try {
          localStorage.setItem(LEGACY_TOKEN_KEY, saved.accessToken);
          if (mapped) {
            localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(mapped));
          }
        } catch {
          // Ignore storage errors
        }
        try {
          if (quozen.syncProvider) {
            await quozen.syncProvider.initialize();
          }
        } catch {
          // Ignore sync provider init errors during login
        }
      })
      .catch((error) => {
        console.error('Login Failed:', error);
      });
  }, [signInForDrive]);

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: Boolean(token && user),
        isLoading,
        token,
        login,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function AuthProvider({ children }: { children: ReactNode }) {
  // Run legacy migration strictly once before initial mount (never during subsequent renders)
  useState(() => {
    migrateLegacyQuozenSession();
    return null;
  });

  return (
    <GoogleAuthSessionProvider store={quozenGoogleSessionStore}>
      <AuthBridge>{children}</AuthBridge>
    </GoogleAuthSessionProvider>
  );
}

export const useOptionalAuth = () => useContext(AuthContext);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
