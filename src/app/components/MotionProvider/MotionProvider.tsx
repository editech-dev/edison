"use client";

import { MotionConfig } from 'framer-motion';
import type { ReactNode } from 'react';

// framer-motion follows the visitor's prefers-reduced-motion setting everywhere in the app.
export function MotionProvider({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
