// Every home this person has on this device: their private notes ('') and each workspace they're in (workspaces.ts). All
// of them stay open, so each is up to date, works offline and sends what was written in it whichever one is shown.
//
// A workspace this person is no longer in is closed and not shown. What the device kept of it stays, in case it holds
// something not sent yet; it's used again if they're let back in.
import { createContext } from 'preact';
import { useContext, useEffect, useState } from 'preact/hooks';
import { TREE } from './notes';
import { pb } from './pb';
import { Session } from './session';
import { listenAgain, readWorkspaces, watchWorkspaces, type Invitation, type Workspace } from './workspaces';

const PRIVATE = '';
const read = <T>(key: string, or: T): T => { try { return (JSON.parse(localStorage.getItem(key) ?? 'null') as T) ?? or; } catch { return or; } };
const keep = (key: string, v: unknown) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* private mode */ } };

export class Spaces {
  /** The workspaces this person is in, and those they're invited to. */
  joined: Workspace[] = [];
  invitations: Invitation[] = [];
  /** The one shown: a workspace's id, or '' for the private notes. */
  shown = PRIVATE;
  /** How many times the list has been read: it is again on every change to a workspace or to who is in one. */
  reads = 0;
  private sessions = new Map<string, Session>();
  private asked = false; // whether the server has said which workspaces there are (or couldn't)
  private unwatch: (() => void) | null = null;
  private listeners = new Set<() => void>();
  private busy: Promise<void> = Promise.resolve();
  private closed = false;

  private constructor(private owner: string) {}

  /** Opens what this device has, then catches up. */
  static async open(owner: string): Promise<Spaces> {
    const s = new Spaces(owner);
    await s.add(PRIVATE);
    s.joined = read<Workspace[]>(s.key('workspaces'), []);
    for (const w of s.joined) await s.add(w.id);
    s.shown = read(s.key('shown'), PRIVATE);
    if (!s.sessions.has(s.shown)) s.shown = PRIVATE;
    // Each time the private notes have caught up (at the start, and back online), so may the list of workspaces have.
    const { sync } = s.sessions.get(PRIVATE)!;
    let was = sync.status;
    sync.onChange(() => {
      if (sync.status === was) return;
      was = sync.status;
      if (was === 'synced') void s.refresh();
      else if (was === 'offline') { s.asked = true; s.emit(); }
    });
    for (const x of s.sessions.values()) void x.sync.start();
    return s;
  }

  get session(): Session { return this.sessions.get(this.shown)!; }
  get(workspace: string): Session | undefined { return this.sessions.get(workspace); }

  show(workspace: string) {
    if (workspace === this.shown || !this.sessions.has(workspace)) return;
    this.shown = workspace;
    keep(this.key('shown'), workspace);
    this.emit();
  }

  /** The home a note is in, if this device has it. */
  homeOf(note: string): string | undefined {
    for (const [id, s] of this.sessions) if (s.read.notes.has(note)) return id;
    return undefined;
  }

  /** Whether every home has caught up (or can't now), so a note none of them has isn't on its way. */
  get settled() { return this.asked && [...this.sessions.values()].every((s) => s.sync.status !== 'connecting'); }

  onChange(fn: () => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private emit() { for (const fn of this.listeners) fn(); }
  private key(name: string) { return `quill:${name}:${this.owner}`; }

  /** Reads which workspaces there are, opening new ones and closing those this person isn't in any more. */
  refresh(): Promise<void> {
    this.busy = this.busy.then(async () => {
      if (this.closed) return;
      this.unwatch ??= await watchWorkspaces(pb, () => void this.refresh());
      const { joined, invitations } = await readWorkspaces(pb);
      if (this.closed) return;
      for (const w of joined) if (!this.sessions.has(w.id)) void (await this.add(w.id)).sync.start();
      const gone = [...this.sessions.keys()].filter((id) => id !== PRIVATE && !joined.some((w) => w.id === id));
      this.joined = joined;
      this.invitations = invitations;
      this.reads++;
      keep(this.key('workspaces'), joined);
      if (gone.includes(this.shown)) { this.shown = PRIVATE; keep(this.key('shown'), PRIVATE); }
      const closing = gone.map((id) => this.sessions.get(id)!);
      for (const id of gone) this.sessions.delete(id);
      this.emit();
      for (const s of closing) await s.close();
    }).catch((e) => { if ((e as { status?: number })?.status !== 0) console.warn('quill workspaces', e); })
      .then(() => { this.asked = true; this.emit(); });
    return this.busy;
  }

  /** This person has a new password, and with it a new sign-in: listen with that, and catch up on what was missed. */
  async signedInAgain() {
    try { await listenAgain(pb); } catch { /* offline: connecting again does the same */ }
    void this.refresh();
    for (const s of this.sessions.values()) void s.sync.kick();
  }

  async close() {
    this.closed = true;
    this.unwatch?.();
    await this.busy;
    this.unwatch?.();
    await Promise.all([...this.sessions.values()].map((s) => s.close()));
  }

  private async add(id: string): Promise<Session> {
    const s = await Session.open({ owner: this.owner, ...(id ? { workspace: id } : {}) });
    this.sessions.set(id, s);
    let was = s.sync.status;
    s.sync.onChange(() => { if (s.sync.status !== was) { was = s.sync.status; this.emit(); } });
    s.sync.onDoc((key) => { if (key === TREE && id !== this.shown) this.emit(); });
    return s;
  }
}

export const SpacesCtx = createContext<Spaces>(null!);

/** The homes, re-rendering when they, or which is shown, change. */
export function useSpaces(): Spaces {
  const s = useContext(SpacesCtx);
  const [, bump] = useState(0);
  useEffect(() => {
    let queued = false;
    return s.onChange(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; bump((n) => n + 1); });
    });
  }, [s]);
  return s;
}
