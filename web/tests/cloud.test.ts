import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Cloud, retryDelay, type LiveRemoteStore } from '../src/cloud/cloud';
import { LocalDb } from '../src/data/localDb';
import { change } from '../src/sync/change';
import type { Batch } from '../src/sync/remoteStore';
import { FakeRemote } from './fakeRemote';

class LiveFake extends FakeRemote implements LiveRemoteStore {
  listening = 0;
  heard: (batch: Batch) => void = () => {};
  failed: (message: string) => void = () => {};
  listen(_: unknown, heard: (batch: Batch) => void, failed: (message: string) => void) {
    this.listening++;
    this.heard = heard;
    this.failed = failed;
    return () => { this.listening--; };
  }
}

let db: LocalDb, server: LiveFake, cloud: Cloud;
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  db = new LocalDb();
  server = new LiveFake();
  cloud = new Cloud(db, server);
});
afterEach(() => vi.useRealTimers());

describe('by itself', () => {
  test('connects, listens, and shows what arrives', async () => {
    cloud.foreground();
    await settle();
    expect(cloud.status()).toMatchObject({ connected: true, pending: 0, problem: '', syncing: false });
    expect(server.listening).toBe(1);
    server.heard({ source: 'all', upTo: 5,
      changes: [change('sports', 's', { id: 's', name: 'Chess' }, { rev: 5 })] });
    await settle();
    expect(db.count('sports')).toBe(1);
  });

  test('stops listening in the background and reads nothing twice when it comes back', async () => {
    cloud.foreground();
    await settle();
    const asked = server.asked;
    cloud.background();
    expect(server.listening).toBe(0);
    cloud.foreground();
    await settle();
    expect(server.listening).toBe(1);
    expect(server.asked, 'the listener alone brings what is new').toBe(asked);
  });

  test('tries again after 5, 10, 20, 40 and then every 60 seconds', () => {
    expect([1, 2, 3, 4, 5, 6, 20].map(retryDelay))
      .toEqual([5000, 10000, 20000, 40000, 60000, 60000, 60000]);
  });

  test('keeps a change while the server is away and sends it later without being asked', async () => {
    cloud.foreground();
    await settle();
    server.offline = true;
    db.insert('sports', { id: 's', name: 'Chess' });
    cloud.requestSync();
    await settle();
    expect(cloud.status()).toMatchObject({ pending: 1, problem: 'No connection.' });
    server.offline = false;
    await vi.advanceTimersByTimeAsync(4900);
    expect(server.accepted).toBe(0);
    await vi.advanceTimersByTimeAsync(200);
    expect(server.accepted).toBe(1);
    expect(cloud.status()).toMatchObject({ pending: 0, problem: '' });
  });

  test('sends at once when the network comes back', async () => {
    cloud.foreground();
    await settle();
    server.offline = true;
    cloud.setOnline(false);
    db.insert('sports', { id: 's', name: 'Chess' });
    expect(cloud.status()).toMatchObject({ online: false, pending: 1 });
    server.offline = false;
    cloud.setOnline(true);
    await settle();
    expect(server.accepted).toBe(1);
  });

  test('starts listening again half a minute after the live updates failed', async () => {
    cloud.foreground();
    await settle();
    server.failed('refused');
    expect(server.listening).toBe(0);
    expect(cloud.status().problem).toBe('refused');
    await vi.advanceTimersByTimeAsync(30_000);
    expect(server.listening).toBe(1);
    expect(cloud.status().problem).toBe('');
  });

  test('a first visitor is connected soon after one lost request', async () => {
    server.offline = true;
    cloud.foreground();
    await settle();
    expect(cloud.status()).toMatchObject({ connected: false, problem: 'No connection.' });
    server.offline = false;
    await vi.advanceTimersByTimeAsync(1000);
    expect(cloud.status()).toMatchObject({ connected: true, problem: '' });
  });

  test('says that nothing is online yet and looks again later', async () => {
    server.isReady = false;
    cloud.foreground();
    await settle();
    expect(cloud.status()).toMatchObject({ connected: false, festivalOnline: false });
    server.isReady = true;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(cloud.status().connected).toBe(true);
  });
});
