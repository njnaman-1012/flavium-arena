/**
 * Which Firebase the app talks to. In this stage that is only the emulators on this computer:
 * the name "demo-…" makes Firebase itself refuse to contact a real project, and the content
 * policy (firebase.json) blocks every other address too. The real project is added in the last
 * stage, after the owner has agreed.
 */
export const FIREBASE = {
  projectId: 'demo-flavium',
  apiKey: 'emulator-only',
  appId: '1:1:web:1',
};

export const EMULATORS = { host: '127.0.0.1', firestorePort: 8080, authPort: 9099 };
