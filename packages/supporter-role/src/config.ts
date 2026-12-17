/**
 * Settings read from environment variables. Credentials come only from the
 * environment and are never written to disk by this package.
 */
export interface Config {
	/** Bot account handle or DID, used to sign in to Colibri. */
	botIdentifier: string;
	/** Bot account app password. Never logged. */
	botPassword: string;
	/** DID of the Colibri space to manage. */
	spaceDid: string;
	/** Bluesky list of supporters: a `bsky.app` list URL or an `at://` list URI. */
	supportersList: string;
	/** Name of the role to grant. Matched exactly against the space's roles. */
	roleName: string;
	/** Invite link used once to join the space, if the bot is not a member yet. */
	inviteUrl: string | undefined;
	/** Where the Colibri session is kept between runs. */
	sessionFile: string;
	/** Minutes between full reconciliations, which catch joins missed while offline. */
	reconcileMinutes: number;
	/** Optional overrides for sandboxes such as Atmosphere in a Box. */
	plcUrl: string | undefined;
	appView: string | undefined;
	pdsUrl: string | undefined;
}

const DID_PATTERN = /^did:[a-z]+:[A-Za-z0-9._:%-]+$/;

function required(env: NodeJS.ProcessEnv, name: string): string {
	const value = env[name]?.trim();
	if (!value) throw new Error(`Missing required environment variable ${name}`);
	return value;
}

function optional(env: NodeJS.ProcessEnv, name: string): string | undefined {
	const value = env[name]?.trim();
	return value ? value : undefined;
}

export function parseConfig(env: NodeJS.ProcessEnv): Config {
	const spaceDid = required(env, 'SUPPORTER_ROLE_SPACE_DID');
	if (!DID_PATTERN.test(spaceDid)) {
		throw new Error(`SUPPORTER_ROLE_SPACE_DID must be a DID, got "${spaceDid}"`);
	}

	const minutesRaw = optional(env, 'SUPPORTER_ROLE_RECONCILE_MINUTES') ?? '15';
	const reconcileMinutes = Number(minutesRaw);
	if (!Number.isFinite(reconcileMinutes) || reconcileMinutes < 1) {
		throw new Error(`SUPPORTER_ROLE_RECONCILE_MINUTES must be at least 1, got "${minutesRaw}"`);
	}

	return {
		botIdentifier: required(env, 'SUPPORTER_ROLE_BOT_HANDLE'),
		botPassword: required(env, 'SUPPORTER_ROLE_BOT_PASSWORD'),
		spaceDid,
		supportersList: required(env, 'SUPPORTER_ROLE_LIST'),
		roleName: optional(env, 'SUPPORTER_ROLE_ROLE_NAME') ?? 'Supporter',
		inviteUrl: optional(env, 'SUPPORTER_ROLE_INVITE'),
		sessionFile: optional(env, 'SUPPORTER_ROLE_SESSION_FILE') ?? '.colibri-bot.json',
		reconcileMinutes,
		plcUrl: optional(env, 'SUPPORTER_ROLE_PLC_URL'),
		appView: optional(env, 'SUPPORTER_ROLE_APPVIEW'),
		pdsUrl: optional(env, 'SUPPORTER_ROLE_PDS_URL'),
	};
}
