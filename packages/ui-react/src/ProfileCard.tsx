import { useState } from "react";
import { Card } from "./Card";
import { LinkCard } from "./LinkCard";
import type { ProfileData } from "./types";

export interface ProfileCardProps {
	/** `null` while loading. */
	profile?: ProfileData | null;
	locale?: string;
}

function compact(n: number, locale?: string): string {
	return new Intl.NumberFormat(locale, { notation: "compact" }).format(n);
}

/** Bluesky profile summary: banner, avatar (or initials), bio and counts. */
export function ProfileCard({ profile = null, locale }: ProfileCardProps) {
	const [imageLoaded, setImageLoaded] = useState(false);
	const [bannerLoaded, setBannerLoaded] = useState(false);

	if (!profile) {
		return (
			<div className="mx-auto w-full max-w-2xl">
				<Card loading variant="elevated" padding="none" className="overflow-hidden"
					skeleton={
						<>
							<div className="h-32 w-full rounded-t-xl bg-canvas-300 dark:bg-canvas-700" />
							<div className="relative -mt-16 flex justify-center sm:ml-6 sm:justify-start">
								<div className="h-32 w-32 rounded-full border-4 border-white bg-canvas-300 dark:border-canvas-900 dark:bg-canvas-700" />
							</div>
							<div className="space-y-2 p-6 pt-2 sm:pt-4">
								<div className="h-6 w-1/2 rounded bg-canvas-300 dark:bg-canvas-700" />
								<div className="h-4 w-1/3 rounded bg-canvas-300 dark:bg-canvas-700" />
								<div className="h-4 rounded bg-canvas-300 dark:bg-canvas-700" />
							</div>
						</>
					}
				/>
			</div>
		);
	}

	const name = profile.displayName || profile.handle;
	const stats: [string, number][] = [
		["Posts", profile.postsCount],
		["Followers", profile.followersCount],
		["Following", profile.followsCount],
	];

	return (
		<div className="mx-auto w-full max-w-2xl">
			<Card variant="elevated" padding="none" ariaLabel="Profile information">
				<div className="relative h-32 w-full overflow-hidden rounded-t-xl">
					{profile.banner ? (
						<img
							src={profile.banner}
							alt=""
							loading="lazy"
							onLoad={() => setBannerLoaded(true)}
							className={`h-full w-full object-cover transition-opacity duration-300 ${bannerLoaded ? "opacity-100" : "opacity-0"}`}
						/>
					) : (
						<div className="h-full w-full bg-gradient-to-r from-primary-400 to-secondary-400" role="presentation" />
					)}
				</div>
				<div className="relative -mt-16 flex justify-center sm:ml-6 sm:justify-start">
					<div className="h-32 w-32 overflow-hidden rounded-full border-4 border-white bg-canvas-200 dark:border-canvas-900">
						{profile.avatar ? (
							<img
								src={profile.avatar}
								alt={`${name}'s profile picture`}
								loading="lazy"
								onLoad={() => setImageLoaded(true)}
								className={`h-full w-full object-cover transition-opacity duration-300 ${imageLoaded ? "opacity-100" : "opacity-0"}`}
							/>
						) : (
							<div
								role="img"
								aria-label={`${name}'s avatar initials`}
								className="flex h-full w-full items-center justify-center bg-primary-200 text-3xl font-bold text-primary-800 dark:bg-primary-800 dark:text-primary-200"
							>
								{name.charAt(0).toUpperCase()}
							</div>
						)}
					</div>
				</div>
				<div className="p-6">
					<h2 className="text-2xl font-bold text-ink-900 dark:text-ink-50">{name}</h2>
					<p className="font-medium text-ink-700 dark:text-ink-200">@{profile.handle}</p>
					{profile.pronouns && <p className="text-sm text-ink-600 italic dark:text-ink-300">{profile.pronouns}</p>}
					{profile.description && (
						<p className="mb-4 break-words whitespace-pre-wrap text-ink-700 dark:text-ink-200">{profile.description}</p>
					)}
					<div className="flex gap-6 text-sm font-medium" role="list" aria-label="Profile statistics">
						{stats.map(([label, value]) => (
							<div key={label} role="listitem" className="flex items-center gap-1">
								<span className="font-bold text-ink-900 dark:text-ink-50">{compact(value, locale)}</span>
								<span className="text-ink-700 dark:text-ink-200">{label}</span>
							</div>
						))}
					</div>
					<div className="mt-4">
						<LinkCard url={`https://witchsky.app/profile/${profile.did}`} title="View on Bluesky" variant="button" />
					</div>
				</div>
			</Card>
		</div>
	);
}
