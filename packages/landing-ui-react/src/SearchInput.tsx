import { Loader2, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export interface SearchInputProps<T> {
	/** Look up matches for a term. The caller owns the network call. */
	search: (term: string) => Promise<T[]>;
	/** Render one suggestion. */
	renderItem: (item: T) => React.ReactNode;
	/** Keys a suggestion for React. */
	keyOf: (item: T) => string;
	onSelect: (item: T) => void;
	placeholder?: string;
	/** Skip lookups for terms starting with this prefix (e.g. "did:"). */
	skipPrefix?: string;
}

/** Debounced suggestion box. Zero app logic: the lookup is injected. */
export function SearchInput<T>({
	search,
	renderItem,
	keyOf,
	onSelect,
	placeholder = "Search…",
	skipPrefix,
}: SearchInputProps<T>) {
	const [value, setValue] = useState("");
	const [suggestions, setSuggestions] = useState<T[]>([]);
	const [loading, setLoading] = useState(false);
	const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

	useEffect(() => () => {
		if (timer.current) clearTimeout(timer.current);
	}, []);

	function handleChange(next: string) {
		setValue(next);
		if (timer.current) clearTimeout(timer.current);

		const term = next.trim();
		if (term.length < 2 || (skipPrefix && term.startsWith(skipPrefix))) {
			setSuggestions([]);
			return;
		}

		timer.current = setTimeout(async () => {
			setLoading(true);
			try {
				setSuggestions(await search(term));
			} finally {
				setLoading(false);
			}
		}, 300);
	}

	return (
		<div className="relative">
			<Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-faint" aria-hidden="true" />
			<input
				type="search"
				value={value}
				placeholder={placeholder}
				aria-label="Search"
				autoComplete="off"
				onChange={(e) => handleChange(e.target.value)}
				className="w-full rounded-md border border-line bg-surface py-2.5 pr-10 pl-9 text-text placeholder:text-faint focus:border-accent focus:outline-none"
			/>
			{loading && (
				<Loader2 className="absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 animate-spin text-muted" aria-label="Searching" />
			)}
			{suggestions.length > 0 && (
				<ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-md border border-line bg-surface shadow-lg" role="listbox">
					{suggestions.map((item) => (
						<li key={keyOf(item)} role="option" aria-selected={false}>
							<button
								type="button"
								onClick={() => {
									onSelect(item);
									setSuggestions([]);
									setValue("");
								}}
								className="block w-full px-3 py-2 text-left hover:bg-surface-2"
							>
								{renderItem(item)}
							</button>
						</li>
					))}
				</ul>
			)}
		</div>
	);
}
