import { coreProjects, extraProjects } from "./data/projects";

export const W = 980;
export const H = 520;

export type NodeType = "master" | "project" | "service";
export type Direction = "up" | "down" | "left" | "right";
export type EdgeVariant = "hub" | "service" | "shared" | "platform";
export type Anchor = "start" | "middle" | "end";

export interface GNode {
  id: string;
  cx: number;
  cy: number;
  r: number;
  accent: string;
  logo?: string;
  label: string;
  href: string;
  type: NodeType;
  textNode?: string;
  dashed?: boolean;
}

export interface GEdge {
  a: string;
  b: string;
  variant: EdgeVariant;
}

const ps = Object.fromEntries(
  [...coreProjects, ...extraProjects].map((p) => [p.slug, p]),
);

export const nodes: GNode[] = [
  {
    id: "croft",
    cx: 490,
    cy: 260,
    r: 28,
    accent: "#a5b1ff",
    logo: "/logo.svg",
    label: "croft.click",
    href: "https://croft.click",
    type: "master",
  },

  {
    id: "jasper",
    cx: 337,
    cy: 175,
    r: 21,
    accent: ps.jasper.accent,
    logo: ps.jasper.logo,
    label: "Jasper",
    href: ps.jasper.url,
    type: "project",
  },
  {
    id: "opal",
    cx: 490,
    cy: 80,
    r: 21,
    accent: ps.opal.accent,
    logo: ps.opal.logo,
    label: "Opal",
    href: ps.opal.url,
    type: "project",
  },
  {
    id: "tourmaline",
    cx: 643,
    cy: 175,
    r: 21,
    accent: ps.tourmaline.accent,
    logo: ps.tourmaline.logo,
    label: "Tourmaline",
    href: ps.tourmaline.url,
    type: "project",
  },
  {
    id: "mii",
    cx: 365,
    cy: 55,
    r: 21,
    accent: ps.mii.accent,
    logo: ps.mii.logo,
    label: "@mii",
    href: ps.mii.url,
    type: "project",
  },
  {
    id: "bismuth",
    cx: 643,
    cy: 345,
    r: 21,
    accent: ps.bismuth.accent,
    logo: ps.bismuth.logo,
    label: "Bismuth",
    href: ps.bismuth.url,
    type: "project",
  },
  {
    id: "rock-tumbl",
    cx: 700,
    cy: 470,
    r: 21,
    accent: ps["rock-tumbl"].accent,
    logo: ps["rock-tumbl"].logo,
    label: "rock-tumbl",
    href: ps["rock-tumbl"].url,
    type: "project",
  },
  {
    id: "devlog",
    cx: 490,
    cy: 440,
    r: 21,
    accent: ps.devlog.accent,
    logo: ps.devlog.logo,
    label: "Devlog",
    href: ps.devlog.url,
    type: "project",
  },
  {
    id: "malachite",
    cx: 337,
    cy: 345,
    r: 21,
    accent: ps.malachite.accent,
    logo: ps.malachite.logo,
    label: "Malachite",
    href: ps.malachite.url,
    type: "project",
  },
  {
    id: "hasharium",
    cx: 215,
    cy: 440,
    r: 21,
    accent: ps.hasharium.accent,
    logo: ps.hasharium.logo,
    label: "Hasharium",
    href: ps.hasharium.url,
    type: "project",
  },

  {
    id: "geode",
    cx: 230,
    cy: 260,
    r: 21,
    accent: ps.geode.accent,
    logo: ps.geode.logo,
    label: "geode",
    href: ps.geode.url,
    type: "project",
  },

  {
    id: "clyde",
    cx: 120,
    cy: 365,
    r: 21,
    accent: ps.clyde.accent,
    logo: ps.clyde.logo,
    label: "Clyde",
    href: ps.clyde.url,
    type: "project",
  },

  {
    id: "colibri",
    cx: 95,
    cy: 260,
    r: 15,
    accent: "#7c6cf2",
    logo: "/colibri.svg",
    label: "Colibri",
    href: "https://colibri.social",
    type: "service",
  },
  {
    id: "bluesky",
    cx: 600,
    cy: 28,
    r: 15,
    accent: "#0085ff",
    logo: "/bluesky.svg",
    label: "Bluesky",
    href: "https://bsky.app",
    type: "service",
  },
  {
    id: "grain",
    cx: 178,
    cy: 110,
    r: 15,
    accent: "#d97706",
    logo: "/grain.svg",
    label: "Grain",
    href: "https://grain.social",
    type: "service",
  },
  {
    id: "spark",
    cx: 210,
    cy: 50,
    r: 15,
    accent: "#f59e0b",
    logo: "/spark.svg",
    label: "Spark",
    href: "https://sprk.so",
    type: "service",
  },
  {
    id: "tealfm",
    cx: 805,
    cy: 255,
    r: 15,
    accent: "#2dd4bf",
    label: "Teal.fm",
    href: "https://teal.fm",
    type: "service",
    textNode: "TL",
    dashed: true,
  },

  {
    id: "standardsite",
    cx: 780,
    cy: 420,
    r: 16,
    accent: "#e7e5e4",
    logo: "/standard-site.svg",
    label: "standard.site",
    href: "https://standard.site",
    type: "service",
  },

  {
    id: "leaflet",
    cx: 900,
    cy: 355,
    r: 14,
    accent: "#84cc16",
    logo: "/leaflet.svg",
    label: "Leaflet",
    href: "https://leaflet.pub",
    type: "service",
  },
  {
    id: "pckt",
    cx: 920,
    cy: 445,
    r: 14,
    accent: "#f97316",
    logo: "/pckt.svg",
    label: "Pckt",
    href: "https://pckt.blog",
    type: "service",
  },
  {
    id: "offprint",
    cx: 850,
    cy: 500,
    r: 14,
    accent: "#a78bfa",
    logo: "/offprint.svg",
    label: "Offprint",
    href: "https://offprint.app",
    type: "service",
  },
];

export const edges: GEdge[] = [
  { a: "croft", b: "jasper", variant: "hub" },
  { a: "croft", b: "opal", variant: "hub" },
  { a: "croft", b: "tourmaline", variant: "hub" },
  { a: "croft", b: "bismuth", variant: "hub" },
  { a: "croft", b: "devlog", variant: "hub" },
  { a: "croft", b: "malachite", variant: "hub" },
  { a: "croft", b: "hasharium", variant: "hub" },
  { a: "croft", b: "geode", variant: "hub" },
  { a: "croft", b: "mii", variant: "hub" },
  { a: "geode", b: "colibri", variant: "service" },
  { a: "croft", b: "clyde", variant: "hub" },
  { a: "clyde", b: "colibri", variant: "service" },
  { a: "jasper", b: "grain", variant: "service" },
  { a: "jasper", b: "spark", variant: "service" },
  { a: "opal", b: "bluesky", variant: "service" },
  { a: "malachite", b: "tealfm", variant: "shared" },
  { a: "tourmaline", b: "tealfm", variant: "shared" },

  { a: "bismuth", b: "standardsite", variant: "service" },
  { a: "croft", b: "rock-tumbl", variant: "hub" },
  { a: "rock-tumbl", b: "standardsite", variant: "service" },
  { a: "devlog", b: "standardsite", variant: "service" },
  { a: "standardsite", b: "leaflet", variant: "platform" },
  { a: "standardsite", b: "pckt", variant: "platform" },
  { a: "standardsite", b: "offprint", variant: "platform" },
];

const nm = new Map(nodes.map((n) => [n.id, n]));
export const firstNodeId = nodes[0]?.id ?? null;

export function getNode(id: string): GNode {
  const node = nm.get(id);
  if (!node) throw new Error(`Unknown node: ${id}`);
  return node;
}

/** Shorten an edge so it starts and ends at the node rims, not the centres. */
export function edgePoints(aid: string, bid: string) {
  const a = getNode(aid);
  const b = getNode(bid);
  const dx = b.cx - a.cx;
  const dy = b.cy - a.cy;
  const len = Math.sqrt(dx * dx + dy * dy);
  const ux = dx / len;
  const uy = dy / len;
  return {
    x1: a.cx + a.r * ux,
    y1: a.cy + a.r * uy,
    x2: b.cx - b.r * ux,
    y2: b.cy - b.r * uy,
  };
}

/** Place a label away from the graph centre so it doesn't sit on an edge. */
export function labelPlacement(n: GNode): {
  x: number;
  y: number;
  anchor: Anchor;
} {
  if (n.id === "croft")
    return { x: n.cx, y: n.cy + n.r + 14, anchor: "middle" };

  const dx = n.cx - W / 2;
  const dy = n.cy - H / 2;
  const pad = n.r + 9;

  if (Math.abs(dx) > Math.abs(dy) * 1.2) {
    return dx > 0
      ? { x: n.cx + pad, y: n.cy + 4, anchor: "start" }
      : { x: n.cx - pad, y: n.cy + 4, anchor: "end" };
  } else if (dy < 0) {
    if (n.cy - pad < 18) return { x: n.cx + pad, y: n.cy + 4, anchor: "start" };
    return { x: n.cx, y: n.cy - pad, anchor: "middle" };
  } else {
    return { x: n.cx, y: n.cy + pad + 7, anchor: "middle" };
  }
}

export function edgeStroke(variant: EdgeVariant) {
  if (variant === "shared")
    return { color: "#2dd4bf", width: 1, opacity: 0.55, dash: "3 3" };
  if (variant === "hub")
    return { color: "#57534e", width: 1.5, opacity: 0.7, dash: undefined };
  if (variant === "platform")
    return { color: "#57534e", width: 1, opacity: 0.35, dash: "2 4" };
  return { color: "#57534e", width: 1, opacity: 0.45, dash: "4 3" };
}

/** The nearest node in a direction, weighting the primary axis twice. */
export function pickNearest(
  current: GNode,
  direction: Direction,
): GNode | null {
  const horizontal = direction === "left" || direction === "right";
  const candidates = nodes.filter((n) => {
    if (n.id === current.id) return false;
    if (direction === "left") return n.cx < current.cx;
    if (direction === "right") return n.cx > current.cx;
    if (direction === "up") return n.cy < current.cy;
    return n.cy > current.cy;
  });
  if (!candidates.length) return null;

  return candidates
    .map((n) => {
      const dx = n.cx - current.cx;
      const dy = n.cy - current.cy;
      const primary = horizontal ? Math.abs(dx) : Math.abs(dy);
      const secondary = horizontal ? Math.abs(dy) : Math.abs(dx);
      return { node: n, score: primary * 2 + secondary };
    })
    .sort((a, b) => a.score - b.score)[0].node;
}

export const ARROW_DIRECTIONS: Record<string, Direction> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
};
