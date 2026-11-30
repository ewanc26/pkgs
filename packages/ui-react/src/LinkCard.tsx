import { ExternalLink } from "lucide-react";
import { InternalCard } from "./InternalCard";

export interface LinkCardBadge {
	text: string;
	color?: "mint" | "sage";
}

export interface LinkCardProps {
	url: string;
	title: string;
	emoji?: string;
	description?: string;
	badges?: LinkCardBadge[];
	meta?: string;
	variant?: "default" | "button";
}

function domainOf(url: string): string {
	try {
		return new URL(url).hostname.replace("www.", "");
	} catch {
		return "";
	}
}

const BADGE_COLOUR: Record<string, string> = {
	mint: "bg-secondary-100 text-secondary-800 dark:bg-secondary-900 dark:text-secondary-200 font-medium",
	sage: "bg-primary-100 text-primary-800 dark:bg-primary-900 dark:text-primary-200 font-medium",
	default: "text-ink-800 uppercase font-semibold dark:text-ink-100",
};

export function LinkCard({ url, title, emoji, description, badges, meta, variant = "default" }: LinkCardProps) {
	if (variant === "button") {
		return (
			<InternalCard href={url} className="flex-row! items-center! justify-center! gap-2!">
				<span className="font-medium">{title}</span>
				<ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
			</InternalCard>
		);
	}

	const shownDescription = description || domainOf(url);
	return (
		<InternalCard href={url}>
			<div className="min-w-0 flex-1 space-y-2">
				{(emoji || (badges && badges.length > 0)) && (
					<div className="flex flex-wrap items-center gap-2">
						{emoji && <span className="text-lg leading-none">{emoji}</span>}
						{badges?.map((badge) => (
							<span key={badge.text} className={`rounded px-2 py-0.5 text-xs ${BADGE_COLOUR[badge.color ?? "default"]}`}>
								{badge.text}
							</span>
						))}
					</div>
				)}
				<h3 className="font-semibold break-words text-ink-900 dark:text-ink-50">{title}</h3>
				{shownDescription && (
					<p className="line-clamp-2 text-sm break-words text-ink-700 dark:text-ink-200">{shownDescription}</p>
				)}
				{meta && <p className="text-xs font-medium text-ink-800 dark:text-ink-100">{meta}</p>}
			</div>
			<ExternalLink className="h-4 w-4 shrink-0 text-ink-700 dark:text-ink-200" aria-hidden="true" />
		</InternalCard>
	);
}
