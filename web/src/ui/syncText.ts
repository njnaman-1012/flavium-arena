import type { CloudStatus } from '../cloud/cloud';

// The texts of MainActivity, MoreFragment and CloudActivity, word for word.

const RETRY = "Sync temporarily unavailable. We'll retry automatically.";

/** The line above the tabs while something has not reached the server, or null. */
export function bannerText(status: CloudStatus): string | null {
  if (!status.connected) {
    return null;
  }
  const changes = status.pending === 1 ? '1 change' : `${status.pending} changes`;
  if (!status.online) {
    return status.pending === 0
      ? 'You are offline. You can keep working; changes sync automatically when you are back '
        + 'online.'
      : `You are offline. ${changes} will sync automatically when you are back online.`;
  }
  if (status.pending === 0) {
    return null;
  }
  return status.problem ? RETRY : `Syncing ${changes}...`;
}

/** The short word on the More tab. */
export function syncLabel(status: CloudStatus): string {
  if (!status.online) {
    return 'Offline';
  }
  if (!status.connected) {
    return '';
  }
  if (status.syncing) {
    return 'Syncing';
  }
  return status.pending === 0 ? 'Synced' : `${status.pending} waiting`;
}

export function syncDetails(status: CloudStatus): { title: string; lines: string[]; note: string } {
  if (status.connected) {
    const lines = [
      `Last synced: ${status.lastSync === 0 ? 'not yet' : timestamp(status.lastSync)}`,
      `Changes pending: ${status.pending}`,
    ];
    if (status.online && status.problem) {
      lines.push(RETRY);
    }
    return { title: status.online ? 'Online' : 'Offline', lines, note: 'Sync happens automatically.' };
  }
  if (!status.online) {
    return {
      title: 'Offline', note: '',
      lines: ['This device connects automatically when it is back online.'],
    };
  }
  if (status.festivalOnline === false) {
    return {
      title: 'The festival is not online yet', note: '',
      lines: ['It will appear here as soon as the organisers have put it online.'],
    };
  }
  return {
    title: 'Connecting...', lines: status.problem ? [RETRY] : [],
    note: 'Sync happens automatically.',
  };
}

/** 2027-01-15 09:05, in the time of the phone. */
export function timestamp(millis: number): string {
  const date = new Date(millis);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} `
    + `${two(date.getHours())}:${two(date.getMinutes())}`;
}
