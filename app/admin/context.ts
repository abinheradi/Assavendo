'use client';

import { createContext, useContext } from 'react';
import type { AdminCtx } from './types';

export const AdminContext = createContext<AdminCtx | null>(null);

export function useAdmin(): AdminCtx {
  const ctx = useContext(AdminContext);
  if (!ctx) throw new Error('Admin context is not available outside the admin console.');
  return ctx;
}
