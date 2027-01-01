// SPDX-License-Identifier: GPL-3.0-or-later
//
// Leads from the challenges page through story, briefing, run and result, and keeps the checkpoints.
// The game itself is reached only through `ChallengeHost`.
import type { ProgressStore } from '../progress/store';
import type { StationData, WeatherMode } from '../types';
import { AlbumCard } from '../ui/albumCard';
import { ChallengeHud } from '../ui/challengeHud';
import { ChallengesPage } from '../ui/challengesPage';
import { FactsCard } from '../ui/factsCard';
import { Intercom } from '../ui/intercom';
import { ResultCard } from '../ui/resultCard';
import { StoryPlayer } from '../ui/storyPlayer';
import { challenge, nextChallenge } from './registry';
import { ChallengeStore } from './store';
import type { CallKey, ChallengeId, ChallengeInfo, ChallengePlay, ChallengeRules, ChallengeWorld, PartStart, RulesContext, RulesStatus, RunSetup, SkyState, StoryShot, TrainTrouble } from './types';

export interface ChallengeHost {
  world: ChallengeWorld;
  /** Leaves the home screen or a run, for the live scene with nothing on it. */
  openStage: () => void;
  /** A close-up of riders is coming. */
  fetchFaces: () => void;
  /** Sets the scene for one story shot. */
  stageShot: (shot: StoryShot) => void;
  /** The slow view behind the challenges page. */
  stageIdle: () => void;
  /** Puts the train at a stop of the challenge, ready to drive. */
  startRun: (setup: RunSetup, startIdx: number, doorsOpen: boolean) => void;
  /** Puts the train where a part of a run begins. */
  startPart: (at: PartStart, setup: RunSetup | undefined) => void;
  /** Moves the train back smoothly after a soft bump without ending the run. */
  reposition: (s: number, message: string) => void;
  /** A key of the intercom was clicked or tapped. */
  onCallKey: (key: CallKey) => void;
  /** Stops the clock and the train. */
  freeze: () => void;
  showWeather: (w: WeatherMode) => void;
  /** Back to the player's own weather. */
  restoreWeather: () => void;
  backToLaunch: () => void;
  /** Leaves for the way into a race against a friend, on the first screen. */
  raceFriend: () => void;
  /** A result is on the screen: what its points have opened can be announced over it. */
  announce: () => void;
  /** Pictures taken on this run, as addresses of images. */
  pictures: () => readonly string[];
}

interface Run {
  info: ChallengeInfo;
  play: ChallengePlay;
  rules: ChallengeRules;
  checkpoint: { idx: number; doorsOpen: boolean; state: unknown };
  /** Mistakes since the last checkpoint. */
  fails: number;
  over: boolean;
}

export class ChallengeController {
  readonly store: ChallengeStore;
  private readonly page: ChallengesPage;
  private readonly story: StoryPlayer;
  private readonly hud: ChallengeHud;
  private readonly intercom: Intercom;
  private readonly facts: FactsCard;
  private readonly resultCard: ResultCard;
  private readonly album: AlbumCard;
  private run: Run | null = null;
  /** The challenge being told, explained or played. */
  private current: ChallengeInfo | null = null;
  /** The run is against a friend: it cannot be stopped or begun again by one player. */
  private match: { over: () => void; quit: () => void } | null = null;
  /** A challenge screen or run is up: the player's own weather and trips are set aside. */
  engaged = false;

  constructor(container: HTMLElement, lines: StationData[][], private readonly host: ChallengeHost, private readonly progress: ProgressStore, store = new ChallengeStore()) {
    this.store = store;
    this.page = new ChallengesPage(container, lines, store, progress, {
      onStory: (id) => this.tell(id),
      onPick: (id) => {
        if (this.engaged && challenge(id).play?.story.some((s) => s.aboard)) host.fetchFaces();
      },
      onDrive: (id) => this.brief(id),
      onBack: () => this.leave(),
      onFriend: () => host.raceFriend(),
    });
    this.story = new StoryPlayer(container, (shot) => host.stageShot(shot));
    this.facts = new FactsCard(container);
    this.hud = new ChallengeHud(container);
    this.intercom = new Intercom(container, (key) => host.onCallKey(key));
    this.resultCard = new ResultCard(container);
    this.album = new AlbumCard(container);
  }

  /** A run is being driven. */
  get playing(): boolean {
    return !!this.run && !this.run.over;
  }

  /** The clock belongs to both players and does not stop. */
  get live(): boolean {
    return this.playing && !!this.match;
  }

  /** The challenge has the line to itself. */
  get alone(): boolean {
    return !!this.current?.play?.setup?.alone;
  }

  /** The run is seen from the driver's seat only. */
  get cabOnly(): boolean {
    return this.playing && !!this.run!.play.setup?.cabOnly;
  }

  /** The line is shut, with nobody on the platforms. */
  get closed(): boolean {
    return !!this.current?.play?.setup?.closed;
  }

  /** The automatic protection is switched off for this run. */
  get unprotected(): boolean {
    return this.playing && !!this.run!.play.setup?.unprotected;
  }

  /** The protection shows its speed and warns, but does not brake the train. */
  get noAutoBrake(): boolean {
    return this.playing && !!this.run!.play.setup?.noAutoBrake;
  }

  /** The speed the driver keeps when the player leaves the train to them; null where there is no driver. */
  get autoKmh(): number | null {
    return (this.playing && this.run!.play.setup?.autoKmh) || null;
  }

  /** The challenge being told, explained or played. */
  get showing(): ChallengeId | null {
    return this.current?.id ?? null;
  }

  get rules(): ChallengeRules | null {
    return this.run?.rules ?? null;
  }

  openPage(id?: ChallengeId): void {
    this.match?.quit();
    this.match = null;
    this.run = null;
    this.current = null;
    this.engaged = true;
    this.clearRun();
    this.host.openStage();
    this.host.stageIdle();
    this.page.show(id);
  }

  leave(): void {
    this.match?.quit();
    this.match = null;
    this.run = null;
    this.current = null;
    this.engaged = false;
    this.page.hide();
    this.clearRun();
    this.host.restoreWeather();
    this.host.backToLaunch();
  }

  /** From the menu during a run, back to the page. */
  quit(): void {
    if (this.match) return this.host.raceFriend();
    const r = this.run;
    if (r && !r.info.medals && !r.over) {
      // Leaving early is fine, and the pictures are kept
      this.store.sawRide(r.info.id);
      if (this.host.pictures().length) {
        r.over = true;
        this.host.freeze();
        return this.showAlbum(r, 0);
      }
    }
    this.openPage(r?.info.id);
  }

  restart(): void {
    if (this.match) return this.hud.say('No starting again against a friend.');
    if (this.run) this.begin(this.run.info.id);
  }

  /** Straight into a challenge: for links and tests by hand. */
  open(id: ChallengeId): void {
    this.engaged = true;
    this.host.openStage();
    this.begin(id);
  }

  /** The quiet view of a challenge, behind the cards of a race between friends. */
  openLobby(id: ChallengeId): void {
    this.match = null;
    this.run = null;
    this.current = challenge(id);
    this.engaged = true;
    this.page.hide();
    this.clearRun();
    this.host.openStage();
    this.host.stageShot(this.current.play!.story[0]);
  }

  /** A run against a friend, by rules that know the friend's train. */
  startMatch(id: ChallengeId, rules: ChallengeRules, match: { over: () => void; quit: () => void }): void {
    this.begin(id, rules);
    this.match = match;
  }

  private clearRun(): void {
    this.hud.clear();
    this.intercom.update(null);
  }

  private tell(id: ChallengeId): void {
    const c = challenge(id);
    if (!c.play || !this.progress.opensChallenge(id)) return;
    this.current = c;
    this.page.hide();
    this.story.play(c.play.story, 'Go on', () => {
      this.store.sawStory(id);
      this.brief(id);
    });
  }

  private brief(id: ChallengeId): void {
    const c = challenge(id);
    if (!c.play || !this.progress.opensChallenge(id)) return;
    this.current = c;
    this.page.hide();
    this.hud.briefing(c, () => this.begin(id), () => this.openPage(id));
  }

  private begin(id: ChallengeId, given?: ChallengeRules): void {
    const info = challenge(id);
    const play = info.play;
    if (!play) return;
    this.current = info;
    this.match = null;
    const rules = given ?? play.createRules(this.host.world);
    this.run = {
      info, play, rules, fails: 0, over: false,
      checkpoint: { idx: 0, doorsOpen: play.setup?.doorsOpen ?? false, state: rules.save() },
    };
    this.host.showWeather(play.setup?.weather ?? 'day');
    this.fromCheckpoint();
  }

  private fromCheckpoint(): void {
    const r = this.run;
    if (!r) return;
    r.rules.load(r.checkpoint.state);
    // The rules may go on changing what they were given
    r.checkpoint.state = r.rules.save();
    r.over = false;
    if (r.rules.start) this.host.startPart(r.rules.start(r.checkpoint.idx), r.play.setup);
    else this.host.startRun(r.play.setup!, r.checkpoint.idx, r.checkpoint.doorsOpen);
  }

  // ---- called by the game while a run is on -------------------------------------------------

  step(ctx: RulesContext, dt: number): void {
    if (this.playing) this.settle(this.run!.rules.step(ctx, dt), ctx);
  }

  /** The doors have shut and the signal is clear. */
  doorsShut(ctx: RulesContext): void {
    const r = this.run;
    if (!r || r.over || r.play.parts) return;
    r.rules.doorsShut?.(ctx);
    if (ctx.targetIdx < 1) return;
    r.checkpoint = { idx: ctx.targetIdx - 1, doorsOpen: false, state: r.rules.save() };
    r.fails = 0;
  }

  missed(ctx: RulesContext, st: StationData): void {
    if (this.playing) this.settle(this.run!.rules.missed?.(st) ?? 'running', ctx);
  }

  /** Whether the doors must stay open. Tells the player why. */
  holdsDoors(ctx: RulesContext): boolean {
    const why = this.playing ? this.run!.rules.holdDoors?.(ctx) : null;
    if (why) this.hud.say(why);
    return !!why;
  }

  /** Whether the challenge takes a press of H or E for itself. */
  takesKey(which: 'horn' | 'doors', ctx: RulesContext): boolean {
    const text = this.playing ? this.run!.rules.key?.(which, ctx) ?? null : null;
    if (text) this.hud.say(text);
    return text !== null;
  }

  /** What answers the horn, said as it is heard. Gives the metres to a guard who whistles. */
  answer(): number | null {
    const a = this.playing ? this.run!.rules.answer?.() : null;
    if (a) this.hud.say(a.text);
    return a?.whistleM ?? null;
  }

  /** Whether the challenge has an intercom, and so takes its keys. */
  press(key: CallKey, ctx: RulesContext): boolean {
    if (!this.playing || !this.run!.rules.press) return false;
    this.run!.rules.press(key, ctx);
    return true;
  }

  /** Somebody waits for the driver to pick up. */
  get ringing(): boolean {
    return this.playing && !!this.run!.rules.ringing;
  }

  /** The recording of whoever speaks on the intercom. */
  get voice(): string | null {
    return (this.playing && this.run!.rules.voice) || null;
  }

  /** The next platform is lost in the smoke, and nothing may give it away. */
  stopHidden(ctx: RulesContext): boolean {
    return this.playing && !!this.run!.rules.stopHidden?.(ctx);
  }

  atpTargetS(ctx: RulesContext, stationS: number): number {
    return (this.playing ? this.run!.rules.atpTargetS?.(ctx, stationS) : undefined) ?? stationS;
  }

  /** Also between parts, so a signal does not change behind a scene or a card. */
  signalClear(id: string): boolean {
    return this.run?.rules.signalClear?.(id) ?? true;
  }

  trouble(ctx: RulesContext): TrainTrouble | null {
    return this.playing ? this.run!.rules.trouble?.(ctx) ?? null : null;
  }

  /** The sky of the run; it stays while the result is shown. */
  sky(ctx: RulesContext): SkyState | null {
    return this.run?.rules.sky?.(ctx) ?? null;
  }

  markKmh(ctx: RulesContext): number | null {
    return this.playing ? this.run!.rules.markKmh?.(ctx) ?? null : null;
  }

  hint(ctx: RulesContext): string | undefined {
    return this.playing ? this.run!.rules.hint?.(ctx) : undefined;
  }

  sightM(ctx: RulesContext): number | null {
    return this.playing ? this.run!.rules.sightM?.(ctx) ?? null : null;
  }

  say(text: string): void {
    this.hud.say(text);
  }

  draw(ctx: RulesContext): void {
    this.hud.update(this.run?.info.name ?? '', this.playing ? this.run!.rules.hud(ctx) : null);
    this.intercom.update(this.playing ? this.run!.rules.intercom?.(ctx) ?? null : null);
  }

  private settle(status: RulesStatus, ctx: RulesContext): void {
    if (status === 'running') return;
    const r = this.run!;
    if (typeof status === 'object' && 'checkpoint' in status) {
      r.checkpoint = { idx: status.checkpoint, doorsOpen: false, state: r.rules.save() };
      r.fails = 0;
      return;
    }
    if (typeof status === 'object' && 'resetS' in status) {
      this.host.reposition(status.resetS, status.message);
      this.hud.say(status.message);
      return;
    }
    r.over = true;
    this.host.freeze();
    this.hud.update('', null);
    this.intercom.update(null);
    if (status === 'done') return this.finish(r);
    if ('scene' in status) {
      r.checkpoint = { idx: status.then, doorsOpen: false, state: r.rules.save() };
      r.fails = 0;
      this.host.openStage();
      this.story.play(r.play.scenes![status.scene], 'Go on', () => this.fromCheckpoint());
      return;
    }

    r.fails++;
    const name = (idx: number): string | undefined => (r.play.parts ? r.play.parts[idx] : ctx.stations[idx]?.name);
    const at = r.rules.checkpointName?.() ?? name(r.checkpoint.idx)!;
    const tip = r.fails >= 2 ? `<p class="mt-3 rounded-xl bg-white/8 px-3.5 py-2.5 text-sm font-semibold">${status.tip}</p>` : '';
    const next = name(r.checkpoint.idx + 1);
    const pass = r.fails >= 4 && r.rules.pass && next
      ? [{ label: `Go on from ${next}`, run: () => this.pass(r) }]
      : [];
    const again = r.play.untimed ? '' : `<p class="text-sm text-slate-100">You start again from ${at}. The time you lost is not counted.</p>`;
    this.hud.card(status.failed, `${again}${tip}${pass.length ? `<p class="mt-3 text-sm text-slate-100">You can also leave this part out. It then ${r.play.parts ? 'brings no points' : 'counts as a slow one'}.</p>` : ''}`, [
      { label: `Try again from ${at}`, run: () => this.fromCheckpoint() },
      ...pass,
      { label: 'Back to challenges', run: () => this.quit() },
    ], () => this.quit());
  }

  /** Leaves out the part that keeps going wrong. */
  private pass(r: Run): void {
    r.rules.load(r.checkpoint.state);
    r.rules.pass!();
    r.checkpoint = { idx: r.checkpoint.idx + 1, doorsOpen: true, state: r.rules.save() };
    r.fails = 0;
    this.fromCheckpoint();
  }

  private onwards(id: ChallengeId): (() => void) | null {
    const next = nextChallenge(id, (other) => this.progress.opensChallenge(other));
    return next ? () => (this.store.get(next.id).storySeen ? this.brief(next.id) : this.tell(next.id)) : null;
  }

  private showAlbum({ info }: Run, points: number): void {
    this.clearRun();
    this.album.show(info.name, this.host.pictures(), points, {
      again: () => this.begin(info.id),
      next: this.onwards(info.id),
      back: () => this.openPage(info.id),
    });
    this.host.announce();
  }

  private finish(r: Run): void {
    const { info, play } = r;
    if (!info.medals) {
      this.store.sawRide(info.id);
      return this.showAlbum(r, this.progress.finishChallenge(info.id, null, false));
    }
    const result = r.rules.result();
    const news = this.store.finish(info.id, result);
    if (this.match) return this.match.over();
    const points = this.progress.finishChallenge(info.id, result.medal, true);
    const show = (): void => {
      this.resultCard.show(info, result, { ...news, points }, {
        retry: () => this.begin(info.id),
        next: this.onwards(info.id),
        back: () => this.openPage(info.id),
      });
      this.host.announce();
    };
    if (play.trueStory) {
      this.host.openStage();
      this.host.stageShot(play.trueStory.shot);
      return this.facts.show(play.trueStory, show);
    }
    if (!play.outro) return show();
    this.host.openStage();
    this.story.play(play.outro(result), 'See the result', show);
  }
}
