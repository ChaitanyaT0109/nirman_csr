import { Briefcase, GraduationCap, HeartPulse, Leaf, LifeBuoy, Sprout, Users, type LucideIcon } from "lucide-react";

/** Nirmaan's seven programme verticals (the Programs menu on nirmaan.org). Keys match projects.vertical. */
export const VERTICALS = {
  holistic_education: { label: "Holistic Education", short: "Education", icon: GraduationCap },
  economic_empowerment: { label: "Economic Empowerment", short: "Livelihoods", icon: Briefcase },
  health_wellbeing: { label: "Health & Wellbeing", short: "Health", icon: HeartPulse },
  environment_sustainability: { label: "Environment & Sustainability", short: "Environment", icon: Leaf },
  rural_development: { label: "Rural Development", short: "Rural", icon: Sprout },
  disaster_relief: { label: "Disaster Relief & Rehabilitation", short: "Disaster relief", icon: LifeBuoy },
  community_development: { label: "Community Development", short: "Community", icon: Users },
} as const satisfies Record<string, { label: string; short: string; icon: LucideIcon }>;

export type Vertical = keyof typeof VERTICALS;
export const VERTICAL_KEYS = Object.keys(VERTICALS) as Vertical[];
export const isVertical = (v: unknown): v is Vertical => typeof v === "string" && v in VERTICALS;
export const verticalLabel = (v: string | null | undefined) => (isVertical(v) ? VERTICALS[v].label : "Other");
