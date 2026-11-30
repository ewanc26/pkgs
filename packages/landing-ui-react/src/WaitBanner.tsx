import { useEffect, useState } from "react";
import type { QuotaWait } from "./run-guard";

export interface WaitBannerProps {
	waiting: QuotaWait;
	onRetry?: () => void;
}

function formatCountdown(secondsLeft: number): string {
	const h = Math.floor(secondsLeft / 3600);
	const m = Math.floor((secondsLeft % 3600) / 60);
	const s = String(secondsLeft % 60).padStart(2, "0");
	return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

function formatResumeTime(resumeAt: number, now: number): string {
	const at = new Date(resumeAt);
	const time = at.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
	return at.toDateString() === new Date(now).toDateString()
		? time
		: `${at.toLocaleDateString(undefined, { weekday: "long" })} ${time}`;
}

/**
 * Shown while an importer is paused for quota: how long, until when, that
 * nothing is wrong, and a way to try again early.
 */
export function WaitBanner({ waiting, onRetry }: WaitBannerProps) {
	const [now, setNow] = useState(() => Date.now());

	useEffect(() => {
		setNow(Date.now());
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, []);

	const secondsLeft = Math.max(0, Math.ceil((waiting.resumeAt - now) / 1000));

	return (
		<div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg border border-amber-500 bg-surface-2 px-4 py-3.5 text-left">
			<div className="min-w-56 flex-[1_1_14rem]">
				<p role="status" className="m-0 text-sm font-semibold text-amber-400">
					{waiting.serverConfirmed
						? "Paused: your server asked us to slow down"
						: "Paused to stay within your write quota"}
				</p>
				<p className="mt-1 mb-0 text-xs text-muted">
					Resumes by itself at {formatResumeTime(waiting.resumeAt, now)}. Your progress is safe; keep this tab
					open.
				</p>
			</div>
			<span aria-hidden="true" className="font-mono text-[1.35rem] text-text tabular-nums">
				{formatCountdown(secondsLeft)}
			</span>
			{onRetry && (
				<button
					type="button"
					onClick={onRetry}
					disabled={secondsLeft === 0}
					className="rounded-md border border-line bg-surface px-3 py-1.5 text-xs text-text hover:border-amber-500 disabled:cursor-default disabled:opacity-50"
				>
					Try now
				</button>
			)}
		</div>
	);
}
