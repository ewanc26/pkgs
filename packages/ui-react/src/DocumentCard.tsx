import { ExternalLink, Tag } from "lucide-react";
import { InternalCard } from "./InternalCard";
import type { StandardSiteDocument } from "./types";

export interface DocumentCardProps {
	document: StandardSiteDocument;
	locale?: string;
}

function formatDate(iso: string, locale?: string): string {
	const date = new Date(iso);
	return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString(locale, { dateStyle: "medium" });
}

/** A post in a publication: cover, title, description, date and tag count. */
export function DocumentCard({ document, locale }: DocumentCardProps) {
	return (
		<InternalCard href={document.url} ariaLabel={document.title}>
			{document.coverImage && (
				<div className="mb-3 overflow-hidden rounded-lg">
					<img
						src={document.coverImage}
						alt={document.title}
						className="h-48 w-full object-cover transition-transform duration-300 hover:scale-105"
					/>
				</div>
			)}
			<div className="relative min-w-0 flex-1 space-y-2">
				{document.publicationName && (
					<span className="inline-block rounded bg-accent-500 px-2 py-0.5 text-xs font-semibold text-white uppercase dark:bg-accent-600">
						{document.publicationName}
					</span>
				)}
				<h4 className="font-semibold break-words text-ink-900 dark:text-ink-50">{document.title}</h4>
				{document.description && (
					<p className="line-clamp-2 text-sm break-words text-ink-700 dark:text-ink-200">{document.description}</p>
				)}
				<p className="pt-1 text-xs font-medium text-ink-800 dark:text-ink-100">{formatDate(document.publishedAt, locale)}</p>
			</div>
			<div className="flex shrink-0 flex-col items-end justify-between gap-2 self-stretch">
				<ExternalLink className="h-4 w-4 text-ink-700 dark:text-ink-200" aria-hidden="true" />
				{document.tags && document.tags.length > 0 && (
					<div className="flex items-center gap-1.5 rounded bg-ink-100 px-2 py-0.5 dark:bg-ink-800">
						<Tag className="h-3 w-3 text-ink-700 dark:text-ink-200" aria-hidden="true" />
						<span className="text-xs font-medium text-ink-800 dark:text-ink-100">{document.tags.length}</span>
					</div>
				)}
			</div>
		</InternalCard>
	);
}
