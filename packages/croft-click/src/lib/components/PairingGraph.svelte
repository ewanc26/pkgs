<script lang="ts">
	import { onDestroy } from "svelte";
	import {
		ARROW_DIRECTIONS,
		H,
		W,
		edgePoints,
		edgeStroke,
		edges,
		firstNodeId,
		getNode,
		labelPlacement,
		nodes,
		pickNearest,
	} from "../graph";

	// Camera is the viewBox origin in graph units. Zoom is fixed at 1.
	let cam = $state({ x: 0, y: 0 });
	let focusedNodeId = $state<string | null>(firstNodeId);
	let isPanning = $state(false);
	let svgEl = $state<SVGSVGElement | undefined>();

	let animFrame: number | null = null;
	let pan: { pointerId: number; start: { x: number; y: number }; cam: { x: number; y: number } } | null = null;

	// Cancel any running camera animation when the graph unmounts.
	onDestroy(() => {
		if (animFrame !== null) cancelAnimationFrame(animFrame);
	});

	function animateCamera(targetX: number, targetY: number) {
		if (animFrame !== null) cancelAnimationFrame(animFrame);

		const startX = cam.x;
		const startY = cam.y;
		const dx = targetX - startX;
		const dy = targetY - startY;
		const duration = 260;
		const startTime = performance.now();

		function step(now: number) {
			const p = Math.min((now - startTime) / duration, 1);
			const ease = 1 - Math.pow(1 - p, 3);
			cam = { x: startX + dx * ease, y: startY + dy * ease };
			animFrame = p < 1 ? requestAnimationFrame(step) : null;
		}

		animFrame = requestAnimationFrame(step);
	}

	function setFocused(id: string, smooth = true) {
		focusedNodeId = id;
		const node = getNode(id);
		const targetX = node.cx - W / 2;
		const targetY = node.cy - H / 2;
		if (smooth) {
			animateCamera(targetX, targetY);
		} else {
			cam = { x: targetX, y: targetY };
		}
	}

	function focusById(id: string) {
		const el = svgEl?.querySelector<SVGAElement>(`[data-node-id="${id}"]`);
		el?.focus();
		setFocused(id);
	}

	function handleKeyDown(e: KeyboardEvent, id: string) {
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

	function onPointerDown(e: PointerEvent) {
		// Let link clicks through; only drag the background.
		if (e.target instanceof Element && e.target.closest("a")) return;

		pan = {
			pointerId: e.pointerId,
			start: { x: e.clientX, y: e.clientY },
			cam: { x: cam.x, y: cam.y },
		};
		isPanning = true;
		svgEl?.setPointerCapture(e.pointerId);
	}

	function onPointerMove(e: PointerEvent) {
		const p = pan;
		if (!p || p.pointerId !== e.pointerId) return;

		cam = {
			x: p.cam.x - (e.clientX - p.start.x),
			y: p.cam.y - (e.clientY - p.start.y),
		};
	}

	function endPan(e: PointerEvent) {
		const p = pan;
		if (!p || p.pointerId !== e.pointerId) return;

		isPanning = false;
		try {
			svgEl?.releasePointerCapture(e.pointerId);
		} catch {
			// Capture may already be released; nothing to undo.
		}
		pan = null;
	}

	const viewBox = $derived(`${cam.x} ${cam.y} ${W} ${H}`);
</script>

<section class="pairing-graph mx-auto mb-14 flex w-full max-w-6xl flex-col items-center">
	<div class="graph-container panel">
		<svg
			bind:this={svgEl}
			{viewBox}
			xmlns="http://www.w3.org/2000/svg"
			role="img"
			aria-labelledby="graphTitle graphDesc"
			class={isPanning ? "panning" : undefined}
			onpointerdown={onPointerDown}
			onpointermove={onPointerMove}
			onpointerup={endPan}
			onpointercancel={endPan}
			onpointerleave={endPan}
		>
			<title id="graphTitle">croft.click project relationship graph</title>
			<desc id="graphDesc">
				Interactive network of projects and services connected to croft.click. Use Tab to move through nodes,
				arrow keys to move spatially, and drag the background to pan.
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

			{#each edges as edge (`${edge.a}-${edge.b}`)}
				{@const pts = edgePoints(edge.a, edge.b)}
				{@const s = edgeStroke(edge.variant)}
				<line
					x1={pts.x1}
					y1={pts.y1}
					x2={pts.x2}
					y2={pts.y2}
					stroke={s.color}
					stroke-width={s.width}
					stroke-opacity={s.opacity}
					stroke-dasharray={s.dash}
					aria-hidden="true"
					focusable="false"
				/>
			{/each}

			{#each nodes as node (node.id)}
				{@const pos = labelPlacement(node)}
				{@const imgSize = node.r * 1.2}
				{@const imgOff = node.r * 0.6}
				{@const isFocused = focusedNodeId === node.id}
				{@const tabbable = isFocused || (!focusedNodeId && node.id === firstNodeId)}

				<g>
					<a
						href={node.href}
						rel="noopener"
						target="_blank"
						data-node-id={node.id}
						tabindex={tabbable ? 0 : -1}
						aria-label="Open {node.label} {node.type === 'master' ? 'site' : node.type} in a new tab"
						onfocus={() => setFocused(node.id)}
						onkeydown={(e) => handleKeyDown(e, node.id)}
					>
						<title>{node.label}</title>

						<circle
							class="node-circle"
							cx={node.cx}
							cy={node.cy}
							r={node.r}
							fill={node.accent}
							fill-opacity={node.type === "master" ? 0.22 : 0.18}
							stroke={node.accent}
							stroke-width={node.type === "master" ? 2 : 1.5}
							stroke-dasharray={node.dashed ? "3 2" : undefined}
							filter={`url(#${node.type === "master" ? "node-glow" : "node-glow-sm"})`}
							aria-hidden="true"
							focusable="false"
						/>

						{#if isFocused}
							<circle
								cx={node.cx}
								cy={node.cy}
								r={node.r + 6}
								fill="none"
								stroke={node.accent}
								stroke-width="1"
								opacity="0.7"
								aria-hidden="true"
								focusable="false"
							/>
						{/if}

						{#if node.logo}
							<image
								href={node.logo}
								x={node.cx - imgOff}
								y={node.cy - imgOff}
								width={imgSize}
								height={imgSize}
								aria-hidden="true"
								focusable="false"
							/>
						{/if}

						{#if node.textNode}
							<text
								x={node.cx}
								y={node.cy + 3}
								text-anchor="middle"
								font-family="JetBrains Mono, monospace"
								font-size="8"
								fill={node.accent}
								letter-spacing="0.06em"
								aria-hidden="true"
								focusable="false"
							>
								{node.textNode}
							</text>
						{/if}
					</a>

					<text
						x={pos.x}
						y={pos.y}
						text-anchor={pos.anchor}
						font-family="JetBrains Mono, monospace"
						font-size={node.type === "service" ? 9 : node.type === "master" ? 10 : 11}
						fill={node.type === "project" ? "#c4bfba" : node.type === "master" ? "#fafaf9" : "#78716c"}
						letter-spacing="0.08em"
						aria-hidden="true"
						focusable="false"
					>
						{node.label}
					</text>
				</g>
			{/each}
		</svg>
	</div>
</section>
