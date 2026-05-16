import type { Finding } from "../types";
import type { Entitlement } from "../billing/entitlement";
import { isUnlocked } from "../billing/entitlement";

export interface DashboardItem {
  detector: string;
  wastedDollars: number;
  wastedMinutes: number;
  fix: string;
}

export interface DashboardModel {
  locked: boolean;
  findingCount: number;
  topDetector: string | null;
  teaserDollars: number;
  items: DashboardItem[];
}

export function buildDashboardModel(
  findings: Finding[],
  entitlement: Entitlement,
): DashboardModel {
  const sorted = [...findings].sort(
    (a, b) => b.wastedDollars - a.wastedDollars,
  );
  const top = sorted[0] ?? null;
  const unlocked = isUnlocked(entitlement);
  return {
    locked: !unlocked,
    findingCount: sorted.length,
    topDetector: top ? top.detector : null,
    teaserDollars: top ? top.wastedDollars : 0,
    items: unlocked
      ? sorted.map((f) => ({
          detector: f.detector,
          wastedDollars: f.wastedDollars,
          wastedMinutes: f.wastedMinutes,
          fix: f.fix,
        }))
      : [],
  };
}
