import type { RunnerOS } from "../types";

// GitHub Actions standard per-minute USD rates for private repos (2026).
export const PER_MINUTE_USD: Record<RunnerOS, number> = {
  linux: 0.008,
  windows: 0.016,
  macos: 0.08,
};
