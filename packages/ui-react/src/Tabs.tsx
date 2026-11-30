export interface Tab {
	id: string;
	label: string;
}

export interface TabsProps {
	tabs: Tab[];
	activeTab: string;
	onTabChange: (tabId: string) => void;
}

export function Tabs({ tabs, activeTab, onTabChange }: TabsProps) {
	return (
		<div className="mb-8" role="tablist" aria-label="Content tabs">
			<div className="flex flex-wrap gap-2">
				{tabs.map((tab) => {
					const active = activeTab === tab.id;
					return (
						<button
							key={tab.id}
							type="button"
							onClick={() => onTabChange(tab.id)}
							role="tab"
							aria-selected={active}
							aria-controls={`${tab.id}-panel`}
							id={`${tab.id}-tab`}
							tabIndex={active ? 0 : -1}
							className={`rounded-full px-4 py-2 text-sm font-medium transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 ${
								active
									? "bg-primary-500 text-white shadow-md dark:bg-primary-400"
									: "bg-canvas-200 text-ink-700 hover:bg-canvas-300 dark:bg-canvas-800 dark:text-ink-200 dark:hover:bg-canvas-700"
							}`}
						>
							{tab.label}
						</button>
					);
				})}
			</div>
		</div>
	);
}
