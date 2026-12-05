/**
 * How the ONNX session is set up, and on what.
 *
 * Kept apart from the runner itself so it can be tested without the native
 * module: the settings and the NNAPI-to-CPU fallback are the parts a change can
 * get wrong, and they are worth a test that runs anywhere.
 */
export type EngineRuntime = {
  /** Threads the session was created with, as requested and as reported back. */
  threads: number;
  /** Where the model ran: nnapi or cpu on the phone, worker when it is off-device. */
  provider: 'nnapi' | 'cpu' | 'worker';
  /** Cores the device reported, or the 4-core assumption when it reported none. */
  cores: number;
  /** Phrases the server answered, when the model is off-device. */
  served?: number;
  /** Phrases the phone had to take back, when the server did not answer. */
  fellBack?: number;
};

/**
 * The session settings, as one testable value.
 *
 * A phone has few cores and the graph is a single long chain of convolutions:
 * one op at a time, with the intra-op threads spread across the cores. Asking
 * for more threads than cores only adds scheduling; asking for parallel ops on
 * a chain graph adds nothing at all.
 */
export function sessionOptions(cores: number): {
  graphOptimizationLevel: 'all';
  intraOpNumThreads: number;
  interOpNumThreads: number;
  executionMode: 'sequential';
} {
  return {
    graphOptimizationLevel: 'all',
    intraOpNumThreads: Math.max(1, Math.min(cores, 4)),
    interOpNumThreads: 1,
    executionMode: 'sequential',
  };
}

/** The cores the device reports, or 4 when it does not say. */
export function deviceCores(): number {
  const reported = Number(
    (globalThis as { navigator?: { hardwareConcurrency?: number } }).navigator
      ?.hardwareConcurrency ?? 0,
  );
  return Number.isFinite(reported) && reported > 0 ? reported : 4;
}

export type SessionFactory = {
  create: (path: string, options: Record<string, unknown>) => Promise<unknown>;
};

/**
 * Creates the session on NNAPI when the device takes it, on the CPU otherwise.
 *
 * NNAPI is tried first and its failure is caught here, so a device that cannot
 * take the graph is a CPU session rather than a dead engine. Whether NNAPI
 * actually accelerated anything is not something the runtime will say - it
 * silently keeps unsupported nodes on the CPU - so the honest answer is the
 * decode time in the readout, measured on the device itself.
 */
export async function createSession(
  factory: SessionFactory,
  modelPath: string,
  cores: number,
): Promise<{ session: unknown; runtime: EngineRuntime }> {
  const base = sessionOptions(cores);
  const threads = base.intraOpNumThreads;
  try {
    const session = await factory.create(modelPath, { ...base, executionProviders: ['nnapi'] });
    return { session, runtime: { threads, provider: 'nnapi', cores } };
  } catch {
    const session = await factory.create(modelPath, base);
    return { session, runtime: { threads, provider: 'cpu', cores } };
  }
}

