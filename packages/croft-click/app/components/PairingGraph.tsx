import {
	useEffect,
	useRef,
	useState,
	type KeyboardEvent as ReactKeyboardEvent,
	type PointerEvent as ReactPointerEvent,
} from "react";
import { coreProjects, extraProjects } from "../lib/data/projects";

const W = 980;
const H = 520;

type NodeType = "master" | "project" | "service";
type Direction = "up" | "down" | "left" | "right";

interface GNode {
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

interface GEdge {
	a: string;
	b: string;
	variant: "hub" | "service" | "shared" | "platform";
}

const ps = Object.fromEntries(
	[...coreProjects, ...extraProjects].map((p) => [p.slug, p]),
);

const nodes: GNode[] = [
	{
		id: "croft",
		cx: 490,
		cy: 260,
		r: 28,
		accent: "#fafaf9",
		logo: "/favicon.svg",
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

const edges: GEdge[] = [
	{ a: "croft", b: "jasper", variant: "hub" },
	{ a: "croft", b: "opal", variant: "hub" },
	{ a: "croft", b: "tourmaline", variant: "hub" },
	{ a: "croft", b: "bismuth", variant: "hub" },
	{ a: "croft", b: "devlog", variant: "hub" },
	{ a: "croft", b: "malachite", variant: "hub" },
	{ a: "croft", b: "hasharium", variant: "hub" },
	{ a: "croft", b: "geode", variant: "hub" },
	{ a: "geode", b: "colibri", variant: "service" },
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
const firstNodeId = nodes[0]?.id ?? null;

function getNode(id: string): GNode {
	const node = nm.get(id);
	if (!node) throw new Error(`Unknown node: ${id}`);
	return node;
}

/** Shorten an edge so it starts and ends at the node rims, not the centres. */
function edgePoints(aid: string, bid: string) {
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
function labelPlacement(n: GNode): { x: number; y: number; anchor: string } {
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
		if (n.cy - pad < 18)
			return { x: n.cx + pad, y: n.cy + 4, anchor: "start" };
		return { x: n.cx, y: n.cy - pad, anchor: "middle" };
	} else {
		return { x: n.cx, y: n.cy + pad + 7, anchor: "middle" };
	}
}

function edgeStroke(variant: GEdge["variant"]) {
	if (variant === "shared")
		return { color: "#2dd4bf", width: 1, opacity: 0.55, dash: "3 3" };
	if (variant === "hub")
		return { color: "#57534e", width: 1.5, opacity: 0.7, dash: undefined };
	if (variant === "platform")
		return { color: "#57534e", width: 1, opacity: 0.35, dash: "2 4" };
	return { color: "#57534e", width: 1, opacity: 0.45, dash: "4 3" };
}

/** The nearest node in a direction, weighting the primary axis twice. */
function pickNearest(current: GNode, direction: Direction): GNode | null {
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

const ARROW_DIRECTIONS: Record<string, Direction> = {
	ArrowLeft: "left",
	ArrowRight: "right",
	ArrowUp: "up",
	ArrowDown: "down",
};

export function PairingGraph() {
	// Camera is the viewBox origin in graph units. Zoom is fixed at 1.
	const [cam, setCam] = useState({ x: 0, y: 0 });
	const [focusedNodeId, setFocusedNodeId] = useState<string | null>(firstNodeId);
	const [isPanning, setIsPanning] = useState(false);

	const svgRef = useRef<SVGSVGElement | null>(null);
	const animFrame = useRef<number | null>(null);
	const pan = useRef<{
		pointerId: number;
		start: { x: number; y: number };
		cam: { x: number; y: number };
	} | null>(null);
	const camRef = useRef(cam);
	camRef.current = cam;

	// Cancel any running camera animation when the graph unmounts.
	useEffect(() => {
		return () => {
			if (animFrame.current !== null) cancelAnimationFrame(animFrame.current);
		};
	}, []);

	function animateCamera(targetX: number, targetY: number) {
		if (animFrame.current !== null) cancelAnimationFrame(animFrame.current);

		const startX = camRef.current.x;
		const startY = camRef.current.y;
		const dx = targetX - startX;
		const dy = targetY - startY;
		const duration = 260;
		const startTime = performance.now();

		function step(now: number) {
			const p = Math.min((now - startTime) / duration, 1);
			const ease = 1 - Math.pow(1 - p, 3);
			setCam({ x: startX + dx * ease, y: startY + dy * ease });
			animFrame.current = p < 1 ? requestAnimationFrame(step) : null;
		}

		animFrame.current = requestAnimationFrame(step);
	}

	function setFocused(id: string, smooth = true) {
		setFocusedNodeId(id);
		const node = getNode(id);
		const targetX = node.cx - W / 2;
		const targetY = node.cy - H / 2;
		if (smooth) {
			animateCamera(targetX, targetY);
		} else {
			setCam({ x: targetX, y: targetY });
		}
	}

	function focusById(id: string) {
		const el = svgRef.current?.querySelector<SVGAElement>(`[data-node-id="${id}"]`);
		el?.focus();
		setFocused(id);
	}

	function handleKeyDown(e: ReactKeyboardEvent<Element>, id: string) {
		const current = getNode(id);
		const direction = ARROW_DIRECTIONS[e.key];

		if (direction) {
			e.preventDefault();
			const next = pickNearest(current, direction);
			if (next) focusById(next.id);
			return;
		}

		switch (e.key) {
			case "Home":
				e.preventDefault();
				if (firstNodeId) focusById(firstNodeId);
				return;
			case "End":
				e.preventDefault();
				if (nodes.length) focusById(nodes[nodes.length - 1].id);
				return;
			case " ":
				e.preventDefault();
				window.open(current.href, "_blank", "noopener");
				return;
		}
	}

	function onPointerDown(e: ReactPointerEvent<SVGSVGElement>) {
		// Let link clicks through; only drag the background.
		if (e.target instanceof Element && e.target.closest("a")) return;

		pan.current = {
			pointerId: e.pointerId,
			start: { x: e.clientX, y: e.clientY },
			cam: { x: camRef.current.x, y: camRef.current.y },
		};
		setIsPanning(true);
		svgRef.current?.setPointerCapture(e.pointerId);
	}

	function onPointerMove(e: ReactPointerEvent<SVGSVGElement>) {
		const p = pan.current;
		if (!p || p.pointerId !== e.pointerId) return;

		setCam({
			x: p.cam.x - (e.clientX - p.start.x),
			y: p.cam.y - (e.clientY - p.start.y),
		});
	}

	function endPan(e: ReactPointerEvent<SVGSVGElement>) {
		const p = pan.current;
		if (!p || p.pointerId !== e.pointerId) return;

		setIsPanning(false);
		try {
			svgRef.current?.releasePointerCapture(e.pointerId);
		} catch {
			// Capture may already be released; nothing to undo.
		}
		pan.current = null;
	}

	const viewBox = `${cam.x} ${cam.y} ${W} ${H}`;

	return (
		<section className="pairing-graph mx-auto mb-14 flex w-full max-w-6xl flex-col items-center">

			<div className="graph-container panel">
				<svg
					ref={svgRef}
					viewBox={viewBox}
					xmlns="http://www.w3.org/2000/svg"
					role="img"
					aria-labelledby="graphTitle graphDesc"
					className={isPanning ? "panning" : undefined}
					onPointerDown={onPointerDown}
					onPointerMove={onPointerMove}
					onPointerUp={endPan}
					onPointerCancel={endPan}
					onPointerLeave={endPan}
				>
					<title id="graphTitle">croft.click project relationship graph</title>
					<desc id="graphDesc">
						Interactive network of projects and services connected to croft.click. Use Tab
						to move through nodes, arrow keys to move spatially, and drag the background to
						pan.
					</desc>

					<defs>
						<filter id="node-glow" x="-60%" y="-60%" width="220%" height="220%">
							<feGaussianBlur stdDeviation="4" result="blur" />
							<feMerge>
								<feMergeNode in="blur" />
								<feMergeNode in="SourceGraphic" />
							</feMerge>
						</filter>
						<filter id="node-glow-sm" x="-60%" y="-60%" width="220%" height="220%">
							<feGaussianBlur stdDeviation="2.5" result="blur" />
							<feMerge>
								<feMergeNode in="blur" />
								<feMergeNode in="SourceGraphic" />
							</feMerge>
						</filter>
					</defs>

					{edges.map((edge) => {
						const pts = edgePoints(edge.a, edge.b);
						const s = edgeStroke(edge.variant);
						return (
							<line
								key={`${edge.a}-${edge.b}`}
								x1={pts.x1}
								y1={pts.y1}
								x2={pts.x2}
								y2={pts.y2}
								stroke={s.color}
								strokeWidth={s.width}
								strokeOpacity={s.opacity}
								strokeDasharray={s.dash}
								aria-hidden="true"
								focusable="false"
							/>
						);
					})}

					{nodes.map((node) => {
						const pos = labelPlacement(node);
						const imgSize = node.r * 1.2;
						const imgOff = node.r * 0.6;
						const isFocused = focusedNodeId === node.id;
						const tabbable = isFocused || (!focusedNodeId && node.id === firstNodeId);

						return (
							<g key={node.id}>
								<a
									href={node.href}
									rel="noopener"
									target="_blank"
									data-node-id={node.id}
									tabIndex={tabbable ? 0 : -1}
									aria-label={`Open ${node.label} ${node.type === "master" ? "site" : node.type} in a new tab`}
									onFocus={() => setFocused(node.id)}
									onKeyDown={(e) => handleKeyDown(e, node.id)}
								>
									<title>{node.label}</title>

									<circle
										className="node-circle"
										cx={node.cx}
										cy={node.cy}
										r={node.r}
										fill={node.accent}
										fillOpacity={node.type === "master" ? 0.22 : 0.18}
										stroke={node.accent}
										strokeWidth={node.type === "master" ? 2 : 1.5}
										strokeDasharray={node.dashed ? "3 2" : undefined}
										filter={`url(#${node.type === "master" ? "node-glow" : "node-glow-sm"})`}
										aria-hidden="true"
										focusable="false"
									/>

									{isFocused && (
										<circle
											cx={node.cx}
											cy={node.cy}
											r={node.r + 6}
											fill="none"
											stroke={node.accent}
											strokeWidth={1}
											opacity={0.7}
											aria-hidden="true"
											focusable="false"
										/>
									)}

									{node.logo && (
										<image
											href={node.logo}
											x={node.cx - imgOff}
											y={node.cy - imgOff}
											width={imgSize}
											height={imgSize}
											aria-hidden="true"
											focusable="false"
										/>
									)}

									{node.textNode && (
										<text
											x={node.cx}
											y={node.cy + 3}
											textAnchor="middle"
											fontFamily="JetBrains Mono, monospace"
											fontSize={8}
											fill={node.accent}
											letterSpacing="0.06em"
											aria-hidden="true"
											focusable="false"
										>
											{node.textNode}
										</text>
									)}
								</a>

								<text
									x={pos.x}
									y={pos.y}
									textAnchor={pos.anchor as "start" | "middle" | "end"}
									fontFamily="JetBrains Mono, monospace"
									fontSize={node.type === "service" ? 9 : node.type === "master" ? 10 : 11}
									fill={node.type === "project" ? "#c4bfba" : node.type === "master" ? "#fafaf9" : "#78716c"}
									letterSpacing="0.08em"
									aria-hidden="true"
									focusable="false"
								>
									{node.label}
								</text>
							</g>
						);
					})}
				</svg>
			</div>
		</section>
	);
}
