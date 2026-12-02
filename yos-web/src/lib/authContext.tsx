'use client';

import React, { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { fetchMyPermissions } from './api';
import { equivalentPermissionKeys, GrantScope, PermissionGrant } from './permissions';

export type Role = {
  id: string;
  level: number;
  wing: string;
  name: string;
  username: string;
  roleName: string;
  hierarchyLevel?: number;
};

interface AuthContextProps {
  role: Role | null;
  token: string | null;
  isAuthenticated: boolean;
  permissions: string[];
  permissionsReady: boolean;
  permissionError: string | null;
  can: (permissionKey: string, scopeType?: GrantScope) => boolean;
  login: (token: string, user: any) => void;
  logout: () => void;
  refreshPermissions: () => Promise<void>;
}

const AuthContext = createContext<AuthContextProps>({
  role: null,
  token: null,
  isAuthenticated: false,
  permissions: [],
  permissionsReady: false,
  permissionError: null,
  can: () => false,
  login: () => {},
  logout: () => {},
  refreshPermissions: async () => {},
});

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<any | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [grants, setGrants] = useState<PermissionGrant[]>([]);
  const [permissionsReady, setPermissionsReady] = useState(false);
  const [permissionError, setPermissionError] = useState<string | null>(null);

  useEffect(() => {
    setToken(localStorage.getItem('yos_jwt_token'));
    try {
      const savedUser = localStorage.getItem('yos_current_user');
      setUser(savedUser ? JSON.parse(savedUser) : null);
    } catch {
      setUser(null);
    }
    setAuthReady(true);
  }, []);

  useEffect(() => {
    if (!authReady) return;
    if (!token) {
      setPermissions([]);
      setGrants([]);
      setPermissionError(null);
      setPermissionsReady(true);
      return;
    }

    let cancelled = false;
    setPermissions([]);
    setGrants([]);
    setPermissionError(null);
    setPermissionsReady(false);
    fetchMyPermissions()
      .then((result) => {
        if (!cancelled) {
          setPermissions(result.permissions || []);
          setGrants((result.grants || []) as PermissionGrant[]);
          if (result.user) setUser(result.user);
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : 'Unable to load role permissions';
        console.error('Failed to load signed-in user permissions:', error);
        setPermissionError(message);
      })
      .finally(() => {
        if (!cancelled) setPermissionsReady(true);
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, token]);

  useEffect(() => {
    if (!authReady) return;
    if (token) {
      localStorage.setItem('yos_jwt_token', token);
    } else {
      localStorage.removeItem('yos_jwt_token');
    }
  }, [token, authReady]);

  useEffect(() => {
    if (!authReady) return;
    if (user) {
      localStorage.setItem('yos_current_user', JSON.stringify(user));
    } else {
      localStorage.removeItem('yos_current_user');
    }
  }, [user, authReady]);

  const isAuthenticated = !!token;

  const refreshPermissions = async () => {
    if (!token) return;
    setPermissionsReady(false);
    setPermissionError(null);
    try {
      const result = await fetchMyPermissions();
      setPermissions(result.permissions || []);
      setGrants((result.grants || []) as PermissionGrant[]);
      if (result.user) setUser(result.user);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unable to load role permissions';
      setPermissionError(message);
      throw error;
    } finally {
      setPermissionsReady(true);
    }
  };

  const role: Role | null = user
    ? {
        id: user.id ?? user.username ?? '',
        level: user.hierarchyLevel ?? user.level ?? 1,
        wing: user.wing ?? 'CIVIL',
        name: user.fullName ?? user.name ?? user.username ?? 'User',
        username: user.username ?? '',
        roleName: user.roleName ?? 'CUSTOM_ROLE',
        hierarchyLevel: user.hierarchyLevel,
      }
    : null;

  // Without a scope this is the plain key test (alias aware, matching the server's
  // equivalentPermissionKeys). With a scope it also requires a grant that covers
  // that scope, mirroring PermissionService.grantCoversScope so the menu cannot
  // open a workspace the API would refuse.
  const can = (permissionKey: string, scopeType?: GrantScope) => {
    const keys = equivalentPermissionKeys(permissionKey);
    if (!scopeType) return keys.some((key) => permissions.includes(key));
    return grants.some(
      (grant) =>
        grant.granted &&
        keys.includes(grant.key) &&
        (grant.scopeType === 'COMPANY' || grant.scopeType === scopeType)
    );
  };

  const login = (loginToken: string, loginUser: any) => {
    setToken(loginToken);
    setUser(loginUser);
  };

  const logout = () => {
    setToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{
      role,
      token,
      isAuthenticated,
      permissions,
      permissionsReady,
      permissionError,
      can,
      login,
      logout,
      refreshPermissions,
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
