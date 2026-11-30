import { Search } from "lucide-react";

export interface SearchBarProps {
	value: string;
	onChange: (value: string) => void;
	placeholder?: string;
	resultCount?: number;
}

export function SearchBar({ value, onChange, placeholder = "Search...", resultCount }: SearchBarProps) {
	return (
		<div role="search">
			<label htmlFor="search-input" className="sr-only">
				Search
			</label>
			<div className="relative">
				<Search className="absolute top-1/2 left-3 h-5 w-5 -translate-y-1/2 text-ink-500 dark:text-ink-400" aria-hidden="true" />
				<input
					id="search-input"
					type="search"
					placeholder={placeholder}
					value={value}
					onChange={(e) => onChange(e.target.value)}
					autoComplete="off"
					className="w-full rounded-lg border-2 border-canvas-300 bg-canvas-100 py-3 pr-4 pl-11 text-ink-900 placeholder-ink-500 transition-colors focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 focus:outline-none dark:border-canvas-700 dark:bg-canvas-900 dark:text-ink-50 dark:placeholder-ink-400 dark:focus:border-primary-400"
				/>
			</div>
			{value && resultCount !== undefined && (
				<p role="status" aria-live="polite" className="mt-2 text-sm text-ink-600 dark:text-ink-300">
					Found {resultCount} {resultCount === 1 ? "result" : "results"}
				</p>
			)}
		</div>
	);
}
