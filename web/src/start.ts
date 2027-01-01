import { initializeApp } from 'firebase/app';
import {
  connectAuthEmulator, indexedDBLocalPersistence, initializeAuth, type Auth,
} from 'firebase/auth';
import {
  connectFirestoreEmulator, initializeFirestore, memoryLocalCache, type Firestore,
} from 'firebase/firestore';
import { Cloud } from './cloud/cloud';
import { EMULATORS, FIREBASE } from './cloud/config';
import { FirestoreRemoteStore } from './cloud/firestoreRemoteStore';
import { FirebaseIdentity } from './cloud/identity';
import { LocalDb } from './data/localDb';
import { takeTurn } from './oneTab';
import { deviceId } from './sync/device';

export interface Running {
  db: LocalDb;
  cloud: Cloud;
}

const AUTH_EMULATOR = `http://${EMULATORS.host}:${EMULATORS.authPort}`;
let connection: { firestore: Firestore; auth: Auth } | null = null;

/** Made once: a tab that gets its turn back uses the same connection. */
function server() {
  if (!connection) {
    const app = initializeApp(FIREBASE);
    // Our own database is the offline copy; Firestore keeps what it reads in memory only.
    const firestore = initializeFirestore(app, { localCache: memoryLocalCache() });
    connectFirestoreEmulator(firestore, EMULATORS.host, EMULATORS.firestorePort);
    // Firebase remembers the sign-in, never the password.
    const auth = initializeAuth(app, { persistence: indexedDBLocalPersistence });
    connectAuthEmulator(auth, AUTH_EMULATOR, { disableWarnings: true });
    connection = { firestore, auth };
  }
  return connection;
}

/** Opens the local data and starts the exchange. Calls "elsewhere" when another tab has it. */
export async function start(insist: boolean, elsewhere: () => void): Promise<Running | null> {
  const turn = await takeTurn(insist);
  if (!turn) {
    elsewhere();
    return null;
  }
  const db = await LocalDb.open('flavium-arena');
  // Asks the browser not to clear the data when it needs space.
  navigator.storage?.persist?.().catch(() => {});

  const { firestore, auth } = server();
  const device = deviceId(db);
  const cloud = new Cloud(db, new FirestoreRemoteStore(firestore, device),
    new FirebaseIdentity(auth, firestore, device, FIREBASE, AUTH_EMULATOR), navigator.onLine);

  const follow = () => (document.visibilityState === 'visible' ? cloud.foreground() : cloud.background());
  const online = () => cloud.setOnline(true);
  const offline = () => cloud.setOnline(false);
  document.addEventListener('visibilitychange', follow);
  addEventListener('online', online);
  addEventListener('offline', offline);
  follow();

  void turn.taken.then(async () => {
    document.removeEventListener('visibilitychange', follow);
    removeEventListener('online', online);
    removeEventListener('offline', offline);
    cloud.background();
    elsewhere();
    await db.close();
    turn.letGo();
  });
  return { db, cloud };
}
