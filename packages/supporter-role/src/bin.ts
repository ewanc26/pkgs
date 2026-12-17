#!/usr/bin/env node
/**
 * supporter-role: keeps the Supporter role on a Colibri space in step with a
 * Bluesky list. Runs as a long-lived process: it grants the role when a
 * supporter joins, and reconciles the whole space on a timer to catch joins it
 * missed while offline.
 */
import { ColibriClient, type Member } from '@colibri-social/sdk';
import { FileStore } from '@colibri-social/sdk/file-store';
import { fetchListMemberDids, resolveListUri } from './bluesky/list.js';
import { parseConfig } from './config.js';
import { errorMessage, grantIfSupporter, reconcileSpace } from './colibri/grant.js';
import { findRoleKey } from './colibri/roles.js';

const log = (message: string): void => {
	console.log(`[supporter-role ${new Date().toISOString()}] ${message}`);
};

async function main(): Promise<void> {
	const config = parseConfig(process.env);

	const client = await ColibriClient.login({
		identifier: config.botIdentifier,
		password: config.botPassword,
		store: new FileStore(config.sessionFile),
		service: config.pdsUrl,
		appView: config.appView,
		plc: config.plcUrl,
		// Joins are the only membership change this bot reacts to. Messages are not needed.
		watch: [config.spaceDid],
	});

	const space = client.space(config.spaceDid);

	if (config.inviteUrl) {
		try {
			await client.join(config.inviteUrl);
			log('joined the space with the invite');
		} catch (error) {
			if ((error as { code?: unknown }).code === 'AlreadyMember') {
				log('already a member of the space');
			} else {
				throw error;
			}
		}
	}

	const roleKey = findRoleKey(await space.roles(), config.roleName);
	const listUri = await resolveListUri(config.supportersList);

	let supporters = new Set<string>();
	const refreshSupporters = async (): Promise<void> => {
		supporters = await fetchListMemberDids(listUri);
		log(`supporters list has ${supporters.size} member(s)`);
	};

	let reconciling = false;
	const reconcile = async (): Promise<void> => {
		if (reconciling) return;
		reconciling = true;
		try {
			await refreshSupporters();
			const result = await reconcileSpace(space, { supporters, roleKey, log });
			log(`reconcile: checked ${result.checked}, granted ${result.granted}, failed ${result.failed}`);
		} catch (error) {
			log(`reconcile failed: ${errorMessage(error)}`);
		} finally {
			reconciling = false;
		}
	};

	const unsubscribe = client.on('memberJoin', async (member: Member) => {
		try {
			if (!supporters.has(member.did)) {
				await refreshSupporters();
			}
			const outcome = await grantIfSupporter(member, { supporters, roleKey, log });
			if (outcome === 'granted') log(`role applied on join for ${member.did}`);
		} catch (error) {
			log(`could not apply role on join for ${member.did}: ${errorMessage(error)}`);
		}
	});

	await reconcile();
	const timer = setInterval(() => void reconcile(), config.reconcileMinutes * 60_000);
	log(`running; reconciling every ${config.reconcileMinutes} minute(s)`);

	const stop = (): void => {
		clearInterval(timer);
		unsubscribe();
		client.close();
		log('stopped');
		process.exit(0);
	};
	process.on('SIGINT', stop);
	process.on('SIGTERM', stop);
}

main().catch((error: unknown) => {
	console.error(`[supporter-role] fatal: ${errorMessage(error)}`);
	process.exit(1);
});
