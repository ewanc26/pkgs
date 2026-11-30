import { ChevronDown } from "lucide-react";

export interface DropdownOption {
	value: string;
	label: string;
}

export interface DropdownProps {
	options: DropdownOption[];
	value: string;
	onChange: (value: string) => void;
	label?: string;
	placeholder?: string;
	id?: string;
}

export function Dropdown({ options, value, onChange, label, placeholder = "Select...", id = "dropdown" }: DropdownProps) {
	return (
		<div className="relative">
			{label && (
				<label htmlFor={id} className="mb-2 block text-sm font-medium text-ink-700 dark:text-ink-200">
					{label}
				</label>
			)}
			<div className="relative">
				<select
					id={id}
					value={value}
					onChange={(e) => onChange(e.target.value)}
					aria-label={label || "Select an option"}
					className="w-full appearance-none rounded-lg border-2 border-canvas-300 bg-canvas-100 py-2 pr-10 pl-3 text-ink-900 transition-colors focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 focus:outline-none dark:border-canvas-700 dark:bg-canvas-900 dark:text-ink-50 dark:focus:border-primary-400"
				>
					<option value="" disabled>
						{placeholder}
					</option>
					{options.map((o) => (
						<option key={o.value} value={o.value}>
							{o.label}
						</option>
					))}
				</select>
				<div className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-ink-500 dark:text-ink-400" aria-hidden="true">
					<ChevronDown className="h-5 w-5" />
				</div>
			</div>
		</div>
	);
}
