import { getApps, initializeApp, applicationDefault, type App } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { config } from "../config.js";

export type FirebaseSettings = {
  nodeEnv?: string;
  projectId?: string;
  authEmulatorHost?: string;
  firestoreEmulatorHost?: string;
};

/**
 * Validate Firebase settings before any network call. Throws a configuration error
 * with a clear message instead of silently falling back to SQL or to the wrong project.
 */
export function validateFirebaseSettings(s: FirebaseSettings) {
  const problems: string[] = [];
  if (!s.projectId)
    problems.push(
      "GOOGLE_CLOUD_PROJECT is required (use demo-di-chung with the emulator).",
    );
  const emulator = !!(s.authEmulatorHost || s.firestoreEmulatorHost);
  for (const [name, value] of [
    ["FIREBASE_AUTH_EMULATOR_HOST", s.authEmulatorHost],
    ["FIRESTORE_EMULATOR_HOST", s.firestoreEmulatorHost],
  ] as const)
    if (value && /^[a-z]+:\/\//i.test(value))
      problems.push(`${name} must be host:port without a scheme (got ${value}).`);
  if (s.nodeEnv === "production") {
    if (emulator)
      problems.push("Emulator hosts must not be set when NODE_ENV=production.");
    if (s.projectId?.startsWith("demo-"))
      problems.push("A demo-* project cannot be used when NODE_ENV=production.");
  } else if (s.projectId?.startsWith("demo-") && !s.firestoreEmulatorHost)
    problems.push(
      "demo-* projects only exist in the emulator; set FIRESTORE_EMULATOR_HOST (e.g. 127.0.0.1:8080).",
    );
  if (problems.length)
    throw new Error(`Firebase configuration invalid:\n- ${problems.join("\n- ")}`);
  return { emulator };
}

let app: App | undefined;
let db: Firestore | undefined;

/** Lazily initialise the Admin SDK. Only called when a Firestore domain is enabled. */
export function firebaseApp(): App {
  if (app) return app;
  const settings = {
    nodeEnv: process.env.NODE_ENV,
    ...config.firebase,
  };
  const { emulator } = validateFirebaseSettings(settings);
  app =
    getApps()[0] ||
    initializeApp(
      emulator
        ? { projectId: settings.projectId }
        : // Cloud: Application Default Credentials (GOOGLE_APPLICATION_CREDENTIALS path or managed identity).
          { projectId: settings.projectId, credential: applicationDefault() },
    );
  return app;
}

export function firestore(): Firestore {
  if (db) return db;
  db = getFirestore(firebaseApp());
  // Never store `undefined`: fail loudly in serializers instead of dropping fields silently.
  db.settings({ ignoreUndefinedProperties: false });
  return db;
}

/** Readiness probe used by GET /health: a single cheap document read. */
export async function firestoreReady(): Promise<boolean> {
  try {
    await firestore().collection("cities").limit(1).get();
    return true;
  } catch {
    return false;
  }
}
