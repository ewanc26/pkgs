import { RefreshCw, type LucideIcon } from "lucide-react";

/** Shared header for the live stat panels: icon, mono label, refresh control. */
export function PanelHeader({
	icon: Icon,
	label,
	loading,
	onRefresh,
	refreshLabel,
}: {
	icon: LucideIcon;
	label: string;
	loading: boolean;
	onRefresh: () => void;
	refreshLabel: string;
}) {
	return (
		<div className="mb-6 flex items-center justify-between">
			<div className="eyebrow flex items-center gap-2 text-muted">
				<Icon size={14} className="text-accent" aria-hidden="true" />
				{label}
			</div>
			<button
				type="button"
				onClick={onRefresh}
				disabled={loading}
				title={refreshLabel}
				aria-label={refreshLabel}
				className="grid h-8 w-8 place-items-center rounded-md text-muted transition hover:bg-surface-2 hover:text-text disabled:cursor-default disabled:opacity-30"
			>
				<RefreshCw size={13} className={loading ? "spin" : undefined} aria-hidden="true" />
			</button>
		</div>
	);
}

export function RetryError({ message, onRetry }: { message: string; onRetry: () => void }) {
	return (
		<div className="flex flex-col items-center gap-3 py-6 text-center text-sm text-red-400">
			<p>{message}</p>
			<button
				type="button"
				onClick={onRetry}
				className="rounded-md border border-line bg-surface px-3 py-1 text-xs text-text transition hover:border-muted hover:bg-surface-2"
			>
				Try again
			</button>
		</div>
	);
}

export function LoadingBar({ children }: { children: string }) {
	return (
		<div className="flex flex-col items-center gap-5 py-10 text-sm text-muted">
			<div className="h-0.5 w-full overflow-hidden rounded-full bg-surface-2">
				<div className="h-full w-[30%] animate-[loading-slide_1.5s_infinite_ease-in-out] bg-accent" />
			</div>
			<span>{children}</span>
		</div>
	);
}
