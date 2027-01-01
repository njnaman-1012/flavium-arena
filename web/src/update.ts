/** Installs the service worker and reports when a new version of the app is ready. */
export function watchForUpdate(ready: (useIt: () => void) => void): void {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) {
    return;
  }
  let asked = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (asked) {
      location.reload();
    }
  });
  navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then((registration) => {
    const offer = (worker: ServiceWorker | null) => {
      // The very first version takes over by itself; only a later one has to wait.
      if (worker?.state === 'installed' && registration.active && registration.active !== worker) {
        ready(() => {
          asked = true;
          worker.postMessage('use the new version');
        });
      }
    };
    offer(registration.waiting);
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing;
      worker?.addEventListener('statechange', () => {
        if (worker.state === 'installed') {
          offer(worker);
        }
      });
    });
    // An installed app can stay open for days: look again whenever it comes to the front.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        registration.update().catch(() => {});
      }
    });
  }).catch(() => {
    // Without it the app works as long as there is internet.
  });
}
