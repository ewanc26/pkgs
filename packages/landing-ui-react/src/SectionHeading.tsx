export interface SectionHeadingProps {
	/** Monospace section index, e.g. "02". Omit to hide. */
	index?: string;
	title: string;
	sub?: string;
}

export function SectionHeading({ index, title, sub }: SectionHeadingProps) {
	return (
		<div className="mb-6">
			<div className="flex items-baseline gap-3">
				{index && (
					<span className="shrink-0 font-mono text-[0.7rem] font-medium tracking-[0.1em] text-accent">
						{index}
					</span>
				)}
				<h2 className="m-0 shrink-0 text-xl font-medium tracking-tight text-text">{title}</h2>
				{/* Hairline that runs to the edge and fades, echoing the terminal rules. */}
				<span
					aria-hidden="true"
					className="h-px min-w-6 flex-1 -translate-y-1 bg-gradient-to-r from-line to-transparent"
				/>
			</div>
			{sub && <p className="mt-2 mb-0 text-[0.825rem] leading-normal text-muted">{sub}</p>}
		</div>
	);
}
