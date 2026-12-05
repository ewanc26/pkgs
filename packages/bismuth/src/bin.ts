import { handleSelfUpdate } from '@ewanc26/self-update';
import { runCLI } from './cli.js'

const updateExit = await handleSelfUpdate({ packageName: '@ewanc26/bismuth', from: import.meta.url });
if (updateExit !== null) process.exit(updateExit);
await runCLI()
