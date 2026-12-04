import { useState } from "react";

/**
 * Player safety hook kept strictly AdSense-compliant:
 * never overrides window.open, never intercepts global document clicks,
 * and never blocks cross-origin navigation or ad requests/clicks.
 */
export function usePlayerAdBlock(_active: boolean = true) {
  const [blockedCount] = useState(0);
  return { blockedCount };
}
