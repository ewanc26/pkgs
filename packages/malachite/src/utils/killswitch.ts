let cancelled = false;
let sigintHandlerRegistered = false;
const controller = new AbortController();

/**
 * Register the SIGINT handler (should be called early in the application)
 */
export function registerKillswitch(): void {
  if (sigintHandlerRegistered) {
    return;
  }

  // Flip the killswitch when the user hits CTRL-C
  process.on('SIGINT', () => {
    if (cancelled) {
      // If already cancelled and user presses Ctrl+C again, force exit
      console.log('\n\nForce quit detected. Exiting immediately...');
      process.exit(1);
    }
    
    console.log('\n\n⚠️  Ctrl+C detected — stopping. A batch already sent finishes; waits are cut short.');
    console.log('Press Ctrl+C again to force quit immediately.\n');
    cancelled = true;
    controller.abort(new Error('Operation cancelled by user'));
  });

  sigintHandlerRegistered = true;
}

/**
 * Manually cancel the import if needed.
 */
export function cancelImport() {
  cancelled = true;
  controller.abort(new Error('Operation cancelled by user'));
}

/**
 * Aborted on the first Ctrl+C. Pass it to waits (rate-limit resets, pacing
 * delays) so they end at once; don't pass it to a write already sent, which
 * should finish so its outcome is known.
 */
export function cancelSignal(): AbortSignal {
  return controller.signal;
}

/** Sleep for `ms`, or less if `signal` aborts; resolves `false` when cut short. */
export function sleepUnlessCancelled(ms: number, signal: AbortSignal = controller.signal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Check whether the import should stop.
 * Call this inside loops, batch processors, etc.
 */
export function isImportCancelled(): boolean {
  return cancelled;
}

/** An AbortSignal that fires once the killswitch is flipped, for core calls that take one. */
export function killswitchSignal(): AbortSignal {
  return controller.signal;
}
