import { Card } from "./Card";
import { DocumentCard } from "./DocumentCard";
import type { StandardSiteDocument } from "./types";

export interface PostCardProps {
	/** `null` while loading; an empty array shows the empty state. */
	documents?: StandardSiteDocument[] | null;
	locale?: string;
}

/** The recent-posts panel: skeleton, list, or an empty-state prompt. */
export function PostCard({ documents = null, locale }: PostCardProps) {
	return (
		<div className="mx-auto w-full max-w-2xl">
			{!documents ? (
				<Card loading variant="elevated" padding="md"
					skeleton={
						<>
							<div className="mb-4 h-6 w-32 rounded bg-canvas-300 dark:bg-canvas-700" />
							<div className="space-y-3">
								{[0, 1, 2].map((i) => (
									<div key={i} className="rounded-lg bg-canvas-200 p-4 dark:bg-canvas-800">
										<div className="mb-2 h-5 w-3/4 rounded bg-canvas-300 dark:bg-canvas-700" />
										<div className="mb-2 h-4 w-full rounded bg-canvas-300 dark:bg-canvas-700" />
										<div className="h-3 w-24 rounded bg-canvas-300 dark:bg-canvas-700" />
									</div>
								))}
							</div>
						</>
					}
				/>
			) : documents.length > 0 ? (
				<Card variant="elevated" padding="md">
					<h2 className="mb-4 text-2xl font-bold text-ink-900 dark:text-ink-50">Recent Posts</h2>
					<div className="space-y-3">
						{documents.map((doc) => (
							<DocumentCard key={doc.url} document={doc} locale={locale} />
						))}
					</div>
				</Card>
			) : (
				<Card variant="flat" padding="lg">
					<p className="text-center text-ink-700 dark:text-ink-300">
						No documents available. Start writing on{" "}
						<a
							href="https://standard.site/"
							className="text-primary-600 hover:underline dark:text-primary-400"
							target="_blank"
							rel="noopener noreferrer"
						>
							Standard.site
						</a>{" "}
						to get started!
					</p>
				</Card>
			)}
		</div>
	);
}
