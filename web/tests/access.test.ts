import { describe, expect, test } from 'vitest';
import * as can from '../src/model/access';
import { ROLES, type Account, type Viewer } from '../src/model/access';
import type { Registration } from '../src/model/types';

// AccessControlTest.java and the last part of FixtureDetailsTest.java.

const account = (id: string, role: string, more: Partial<Account> = {}): Account => ({
  id, name: id, email: '', role, active: true, branchId: null, branchName: '', sportIds: [], sportNames: '',
  ...more,
});
const [faculty, core, asoo] = [account('f1', 'FACULTY'), account('c1', 'CORE'), account('a1', 'ASOO_CORE')];
const coach = account('k1', 'COACH', { sportIds: ['football'] });
const cr = account('b1', 'CAPTAIN', { branchId: 'it' });
const match = (assignedTo: string | null, isFinal = false) => ({ assignedTo, isFinal });
const team = (branchId: string, approved: boolean, sport = 'football') =>
  ({ branchId, approved, category: { sport: { id: sport } } }) as Registration;
const powers = (who: Viewer) => ({
  admin: can.isAdmin(who), staff: can.isStaff(who), football: can.managesSport(who, 'football'),
  chess: can.managesSport(who, 'chess'), history: can.seesHistory(who, 'football'),
  accounts: ROLES.filter((role) => can.managesAccounts(who, role, true)),
});
const nothing = { admin: false, staff: false, football: false, chess: false, history: false, accounts: [] };
const everything = { admin: true, staff: true, football: true, chess: true, history: true };

describe('each role', () => {
  test('the public, an unknown role and a deactivated account have no power at all', () => {
    for (const who of [null, account('v1', 'VIEWER'), { ...faculty, active: false }]) {
      expect(can.roleOf(who)).toBeNull();
      expect(powers(who)).toEqual(nothing);
      expect(can.mayScore(who, 'football', match(null))).toBe(false);
      expect(can.mayFinalise(who, 'football', true)).toBe(false);
      expect(can.seesPrivate(who, 'football', 'it')).toBe(false);
      expect(can.mayRegister(who, 'football', 'it')).toBe(false);
    }
  });

  test('faculty everything; core everything but faculty matters', () => {
    expect(powers(faculty)).toEqual({ ...everything, accounts: [...ROLES] });
    expect(powers(core)).toEqual({ ...everything, accounts: ['ASOO_CORE', 'CAPTAIN'] });
    expect(can.managesAccounts(core, 'CAPTAIN', false)).toBe(false);
    expect(can.managesAccounts(core, 'ASOO_CORE', false)).toBe(true);
    expect(can.managesAccounts(faculty, 'VIEWER', true)).toBe(false);
    expect(can.mayScore(faculty, 'chess', match(null, true))).toBe(true);
    expect([can.mayFinalise(faculty, 'chess', false), can.mayFinalise(core, 'chess', false),
      can.mayFinalise(core, 'chess', true)]).toEqual([true, false, true]);
    expect([can.isFaculty(faculty), can.isFaculty(core)]).toEqual([true, false]);
  });

  test('an asoo core scores what is assigned and not final, and administers nothing', () => {
    expect(powers(asoo)).toEqual({ ...nothing, staff: true, history: true });
    expect([match('a1'), match('other'), match(null), match('a1', true)]
      .map((m) => can.mayScore(asoo, 'football', m))).toEqual([true, false, false, false]);
    expect(can.mayFinalise(asoo, 'football', true)).toBe(false);
    expect(can.mayRegister(asoo, 'football', 'it')).toBe(false);
    expect(can.seesPrivate(asoo, 'chess', 'it')).toBe(true);
  });

  test('a coach manages the assigned sports only', () => {
    expect(powers(coach)).toEqual({ ...nothing, football: true, history: true });
    expect(can.seesHistory(coach, 'chess')).toBe(false);
    expect([can.seesPrivate(coach, 'football', 'it'), can.seesPrivate(coach, 'chess', 'it'),
      can.seesPrivate(coach, null, 'it')]).toEqual([true, false, false]);
    expect([can.mayFinalise(coach, 'football', false), can.mayFinalise(coach, 'chess', true)])
      .toEqual([true, false]);
    expect([can.mayEdit(coach, team('cs', true)), can.mayEdit(coach, team('cs', true, 'chess'))])
      .toEqual([true, false]);
  });

  test('a branch CR registers for their branch, and edits until it is approved', () => {
    expect(powers(cr)).toEqual(nothing);
    expect([can.mayRegister(cr, 'chess', 'it'), can.mayRegister(cr, 'chess', 'cs'),
      can.mayRegister(cr, 'chess', null)]).toEqual([true, false, false]);
    expect([can.mayEdit(cr, team('it', false)), can.mayEdit(cr, team('it', true)),
      can.mayEdit(cr, team('cs', false))]).toEqual([true, false, false]);
    expect([can.maySetLogo(cr, team('it', true)), can.maySetLogo(cr, team('cs', true))])
      .toEqual([true, false]);
    expect([can.seesPrivate(cr, 'chess', 'it'), can.seesPrivate(cr, 'chess', 'cs')]).toEqual([true, false]);
  });
});

test('a refusal says who may not do what', () => {
  can.require(true, core, 'add sports');
  expect(() => can.require(false, cr, 'add sports'))
    .toThrow('Permission denied: A Branch CR is not allowed to add sports.');
  expect(() => can.require(false, null, 'add sports'))
    .toThrow('Permission denied: A public visitor is not allowed to add sports.');
});
