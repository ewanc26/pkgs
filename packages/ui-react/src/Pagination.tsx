import { ChevronLeft, ChevronRight } from "lucide-react";

export interface PaginationProps {
	currentPage: number;
	totalPages: number;
	totalItems: number;
	itemsPerPage: number;
	onPageChange: (page: number) => void;
}

/** Page numbers with ellipses: always the first and last page, and a window around the current one. */
export function pageNumbers(current: number, total: number): (number | "...")[] {
	if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
	const pages: (number | "...")[] = [1];
	if (current > 3) pages.push("...");
	const start = Math.max(2, current - 1);
	const end = Math.min(total - 1, current + 1);
	for (let i = start; i <= end; i++) pages.push(i);
	if (current < total - 2) pages.push("...");
	pages.push(total);
	return pages;
}

const FOCUS =
	"focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600";

export function Pagination({ currentPage, totalPages, totalItems, itemsPerPage, onPageChange }: PaginationProps) {
	if (totalPages <= 1) return null;
	const start = (currentPage - 1) * itemsPerPage + 1;
	const end = Math.min(currentPage * itemsPerPage, totalItems);

	return (
		<nav className="mt-12" aria-label="Pagination navigation">
			<div className="flex items-center justify-center gap-2">
				<button
					type="button"
					onClick={() => currentPage > 1 && onPageChange(currentPage - 1)}
					disabled={currentPage === 1}
					aria-label="Go to previous page"
					className={`flex h-10 w-10 items-center justify-center rounded-lg border-2 border-canvas-300 bg-canvas-100 text-ink-700 transition-colors hover:bg-canvas-200 disabled:cursor-not-allowed disabled:opacity-50 dark:border-canvas-700 dark:bg-canvas-900 dark:text-ink-200 dark:hover:bg-canvas-800 ${FOCUS}`}
				>
					<ChevronLeft className="h-5 w-5" aria-hidden="true" />
				</button>

				{pageNumbers(currentPage, totalPages).map((page, i) =>
					page === "..." ? (
						<span key={`gap-${i}`} aria-hidden="true" className="px-2 text-ink-500 dark:text-ink-400">
							...
						</span>
					) : (
						<button
							key={page}
							type="button"
							onClick={() => onPageChange(page)}
							aria-current={currentPage === page ? "page" : undefined}
							className={`flex h-10 min-w-10 items-center justify-center rounded-lg border-2 px-3 font-medium transition-colors ${FOCUS} ${
								currentPage === page
									? "border-primary-500 bg-primary-500 text-white dark:border-primary-400 dark:bg-primary-400"
									: "border-canvas-300 bg-canvas-100 text-ink-700 hover:bg-canvas-200 dark:border-canvas-700 dark:bg-canvas-900 dark:text-ink-200 dark:hover:bg-canvas-800"
							}`}
						>
							{page}
						</button>
					),
				)}

				<button
					type="button"
					onClick={() => currentPage < totalPages && onPageChange(currentPage + 1)}
					disabled={currentPage === totalPages}
					aria-label="Go to next page"
					className={`flex h-10 w-10 items-center justify-center rounded-lg border-2 border-canvas-300 bg-canvas-100 text-ink-700 transition-colors hover:bg-canvas-200 disabled:cursor-not-allowed disabled:opacity-50 dark:border-canvas-700 dark:bg-canvas-900 dark:text-ink-200 dark:hover:bg-canvas-800 ${FOCUS}`}
				>
					<ChevronRight className="h-5 w-5" aria-hidden="true" />
				</button>
			</div>
			<p className="mt-3 text-center text-sm text-ink-600 dark:text-ink-300">
				Showing {start}–{end} of {totalItems}
			</p>
		</nav>
	);
}
