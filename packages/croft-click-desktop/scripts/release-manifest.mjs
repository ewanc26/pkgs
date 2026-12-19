import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [, , releaseDir, version, tag, repo, notes] = process.argv;
if (!releaseDir || !version || !tag || !repo) {
	console.error('usage: release-manifest.mjs <release-dir> <version> <tag> <repo> [notes]');
	process.exit(1);
}

const asset = (suffix) => `croft-click-desktop-${version}-${suffix}`;
const macApp = asset('macos-universal-unsigned.app.tar.gz');
const windowsSetup = asset('windows-x64-unsigned-setup.exe');
const linuxAppImage = asset('linux-x64-unsigned.AppImage');

const readSignature = (name) => {
	const signature = readFileSync(join(releaseDir, `${name}.sig`), 'utf8').trim();
	if (!signature) throw new Error(`Empty updater signature for ${name}`);
	return signature;
};

const assetUrl = (name) => `https://github.com/${repo}/releases/download/${tag}/${name}`;
const macSignature = readSignature(macApp);

const manifest = {
	version,
	notes: notes || `croft.click desktop ${version} is available.`,
	pub_date: new Date().toISOString(),
	platforms: {
		'darwin-aarch64': { signature: macSignature, url: assetUrl(macApp) },
		'darwin-x86_64': { signature: macSignature, url: assetUrl(macApp) },
		'windows-x86_64': { signature: readSignature(windowsSetup), url: assetUrl(windowsSetup) },
		'linux-x86_64': { signature: readSignature(linuxAppImage), url: assetUrl(linuxAppImage) }
	}
};

writeFileSync(join(releaseDir, 'latest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(
	`Wrote latest.json for ${version} with ${Object.keys(manifest.platforms).length} platform targets`
);
