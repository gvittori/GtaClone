import { useEffect, useRef, useState } from 'react';
import { GameEngine, ScreenPopup } from './game/engine';
import { loadWeaponIconsFromSheet } from './game/textures';
import { Config, HudSnapshot, Weapons } from './game/types';

function PoliceHeadIcon({ active, blink }: { active: boolean; blink: boolean }) {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      className={active && blink ? 'gta-blink' : ''}
      style={{ opacity: active ? 1 : 0.16 }}
      aria-hidden="true"
    >
      {/* Police cap */}
      <path d="M4 9 L12 4 L20 9 L19 12 L5 12 Z" fill="#1d4ed8" stroke="#000" strokeWidth="1.4" />
      <rect x="6" y="10" width="12" height="2.4" fill="#0f172a" />
      <circle cx="12" cy="7.5" r="1.5" fill="#facc15" />
      {/* Face */}
      <circle cx="12" cy="15.5" r="4.6" fill="#f1c27d" stroke="#000" strokeWidth="1.4" />
      {/* Sunglasses & mustache */}
      <rect x="8.8" y="13.8" width="2.8" height="1.8" fill="#09090b" />
      <rect x="12.4" y="13.8" width="2.8" height="1.8" fill="#09090b" />
      <rect x="9.6" y="17.2" width="4.8" height="1.3" fill="#451a03" />
    </svg>
  );
}

function HeartIcon({ alive }: { alive: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 20 20"
      style={{ opacity: alive ? 1 : 0.2 }}
      aria-hidden="true"
    >
      <path
        d="M10 17.5 L3.2 10.7 A4.2 4.2 0 0 1 9.2 4.8 L10 5.6 L10.8 4.8 A4.2 4.2 0 0 1 16.8 10.7 Z"
        fill={alive ? '#ef4444' : '#3f3f46'}
        stroke="#000"
        strokeWidth="1.6"
      />
    </svg>
  );
}

const INITIAL_HUD: HudSnapshot = {
  phase: 'TITLE',
  fps: 60,
  frameMs: 16.6,
  score: 0,
  multiplier: 1,
  lives: Config.INITIAL_LIVES,
  health: 100,
  armor: 50,
  weaponIndex: 1,
  weaponName: 'Pistol',
  ammo: 99,
  wantedLevel: 0,
  bustProgress: 0,
  downState: null,
  hasJailFreeCard: false,
  criminalRecord: null,
  district: 'Downtown Core',
  promptText: '',
  missionTitle: 'FREE ROAM',
  missionText: 'Follow yellow arrow to a ringing payphone',
  missionArrowAngle: null,
  missionArrowVisible: false,
  bannerTitle: '',
  bannerSub: '',
  bannerColor: '#facc15',
  bannerVisible: false,
  speedMph: 0,
  zoomLabel: 'DYNAMIC',
  sfxEnabled: true,
  showRadar: true,
  debugWide: false,
};

export function App() {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const radarRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [popups, setPopups] = useState<ScreenPopup[]>([]);
  const [weaponIcons, setWeaponIcons] = useState<string[]>([]);
  const [initError, setInitError] = useState<string | null>(null);

  useEffect(() => {
    const container = viewportRef.current;
    if (!container) return;

    try {
      const engine = new GameEngine(container, (snap, screenPopups) => {
        setHud(snap);
        setPopups(screenPopups);
      });
      engineRef.current = engine;
      const fallbackIcons = engine.getWeaponIcons();
      setWeaponIcons(fallbackIcons);
      loadWeaponIconsFromSheet(fallbackIcons[0], (urls) => {
        setWeaponIcons(urls);
      });
      if (radarRef.current) {
        engine.setRadarCanvas(radarRef.current);
      }
      setInitError(null);
    } catch (err: unknown) {
      console.error('Failed to initialize 3D game engine:', err);
      setInitError(err instanceof Error ? err.message : String(err));
    }

    return () => {
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (engineRef.current) {
      engineRef.current.setRadarCanvas(hud.showRadar ? radarRef.current : null);
    }
  }, [hud.showRadar, hud.phase]);

  const formattedScore = String(hud.score).padStart(7, '0');
  const activeWeaponIcon = weaponIcons[hud.weaponIndex];

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#111317]">
      {/* Isolated WebGL Three.js Canvas Mount */}
      <div ref={viewportRef} className="absolute inset-0 w-full h-full" />

      {/* Floating Score Popups */}
      {hud.phase === 'PLAYING' && popups.length > 0 && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {popups.map((p, idx) => (
            <div
              key={idx}
              className="absolute font-black text-lg gta-outline -translate-x-1/2 -translate-y-1/2"
              style={{
                left: p.x,
                top: p.y,
                color: p.color,
                opacity: p.alpha,
              }}
            >
              {p.text}
            </div>
          ))}
        </div>
      )}

      {/* IN-GAME RETRO 1997 HUD */}
      {hud.phase !== 'TITLE' && (
        <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-3">
          {/* TOP BAR */}
          <div className="flex items-start justify-between gap-4">
            {/* TOP-LEFT: Weapon Icon + Yellow Ammo + Health/Armor */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2">
                {activeWeaponIcon && (
                  <img
                    src={activeWeaponIcon}
                    alt={hud.weaponName}
                    className="h-10 w-auto object-contain"
                    style={{
                      imageRendering: 'pixelated',
                    }}
                  />
                )}
                <span className="gta-gold-text text-3xl leading-none font-black">
                  {hud.ammo < 0 ? '∞' : String(hud.ammo).padStart(2, '0')}
                </span>
              </div>

              {/* Health & Armor Bars */}
              <div className="flex flex-col gap-1 w-36">
                <div className="h-2.5 bg-black/85 border border-black p-[1px]">
                  <div
                    className="h-full transition-[width] duration-75"
                    style={{
                      width: `${Math.max(0, Math.min(100, hud.health))}%`,
                      backgroundColor: hud.health > 35 ? '#22c55e' : '#ef4444',
                    }}
                  />
                </div>
                <div className="h-2 bg-black/85 border border-black p-[1px]">
                  <div
                    className="h-full bg-sky-400 transition-[width] duration-75"
                    style={{ width: `${Math.max(0, Math.min(100, hud.armor))}%` }}
                  />
                </div>
              </div>

              {/* Quick weapon switcher */}
              <div className="pointer-events-auto flex gap-1 mt-0.5">
                {Weapons.map((w, idx) => (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => engineRef.current?.selectWeapon(idx)}
                    className={`hud-mono px-1.5 py-0.5 text-[10px] font-bold border cursor-pointer ${
                      hud.weaponIndex === idx
                        ? 'bg-amber-400 text-black border-black'
                        : 'bg-black/75 text-slate-300 border-slate-600 hover:border-amber-400'
                    }`}
                  >
                    {idx + 1}
                  </button>
                ))}
              </div>
            </div>

            {/* TOP-CENTER: Police Wanted Heads + Blinking Directional Mission Arrow */}
            <div className="flex flex-col items-center gap-1.5">
              <div className="flex items-center gap-1.5 min-h-[26px]">
                {[1, 2, 3, 4].map((lvl) => (
                  <PoliceHeadIcon
                    key={lvl}
                    active={hud.wantedLevel >= lvl}
                    blink={hud.wantedLevel > 0}
                  />
                ))}
              </div>

              {hud.missionArrowVisible && hud.missionArrowAngle !== null && (
                <div className="flex items-center gap-2 gta-blink">
                  <svg
                    width="34"
                    height="34"
                    viewBox="0 0 36 36"
                    style={{
                      transform: `rotate(${(hud.missionArrowAngle * 180) / Math.PI}deg)`,
                    }}
                  >
                    <polygon
                      points="32,18 14,6 18,14 4,14 4,22 18,22 14,30"
                      fill="#facc15"
                      stroke="#000"
                      strokeWidth="2.2"
                    />
                  </svg>
                </div>
              )}

              {hud.bustProgress > 0.05 && !hud.downState && (
                <div className="bg-red-700 border-2 border-black px-2.5 py-0.5 text-xs font-black tracking-wider text-yellow-300 gta-blink">
                  BUSTING... {Math.round(hud.bustProgress * 100)}%
                </div>
              )}
            </div>

            {/* TOP-RIGHT: Green Multiplier + Gold Score + Lives + FPS */}
            <div className="flex flex-col items-end gap-1">
              <div className="flex items-center gap-2">
                <div className="flex flex-col items-end leading-none">
                  <span className="gta-green-text text-sm font-black">x{hud.multiplier}</span>
                  <span className="gta-green-text text-[11px] font-bold opacity-90">
                    ${(Config.STAGE_CLEAR_SCORE / 1000).toFixed(0)}K GOAL
                  </span>
                </div>
                <span className="gta-gold-text text-4xl leading-none font-black">
                  {formattedScore}
                </span>
              </div>

              <div className="flex items-center gap-2.5">
                <div className="flex items-center gap-1">
                  {[0, 1, 2].map((i) => (
                    <HeartIcon key={i} alive={i < hud.lives} />
                  ))}
                </div>
                <span className="hud-mono text-[11px] font-bold px-1.5 py-0.5 bg-black/80 border border-slate-700 text-emerald-400">
                  {hud.fps} FPS
                </span>
              </div>
            </div>
          </div>

          {/* CENTER MISSION / EVENT BANNER */}
          {hud.bannerVisible && (
            <div className="self-center flex flex-col items-center text-center pointer-events-none my-auto">
              <div
                className="text-4xl md:text-5xl font-black tracking-wider gta-outline uppercase"
                style={{ color: hud.bannerColor }}
              >
                {hud.bannerTitle}
              </div>
              {hud.bannerSub && (
                <div className="mt-1 bg-black/85 border border-black px-3 py-1 text-sm font-bold tracking-wide text-white hud-mono">
                  {hud.bannerSub}
                </div>
              )}
            </div>
          )}

          {/* BOTTOM BAR */}
          <div className="flex items-end justify-between gap-4">
            {/* BOTTOM-LEFT: Mission Description & Current Location + Pause */}
            <div className="flex flex-col items-start gap-1.5 max-w-md">
              {hud.promptText && (
                <div className="bg-amber-400 text-black border-2 border-black px-2.5 py-1 text-xs font-black tracking-wide uppercase hud-mono shadow-[0_2px_0_#000]">
                  {hud.promptText}
                </div>
              )}

              <div className="gta-panel px-2.5 py-1.5 text-xs">
                <div className="flex items-center gap-2">
                  <span className="text-amber-400 font-black tracking-wider uppercase">
                    {hud.district}
                  </span>
                </div>
                <div className="hud-mono text-[11px] text-slate-200 mt-0.5">
                  {hud.missionText}
                </div>
              </div>

              <div className="pointer-events-auto flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => engineRef.current?.togglePause()}
                  className="gta-btn hud-mono px-3 py-1.5 text-xs font-bold bg-amber-400 text-black border-2 border-black"
                >
                  PAUSE [P]
                </button>
              </div>
            </div>

            {/* BOTTOM-RIGHT: Radar Minimap */}
            {hud.showRadar && (
              <div className="gta-panel p-1 shrink-0">
                <canvas
                  ref={radarRef}
                  width={160}
                  height={160}
                  className="block w-[144px] h-[144px] md:w-[160px] md:h-[160px]"
                />
              </div>
            )}
          </div>

          {/* MOBILE TOUCH CONTROLS OVERLAY (Visible on touch devices / small viewports) */}
          <div className="pointer-events-auto md:hidden absolute inset-x-3 bottom-24 flex justify-between items-end select-none">
            {/* D-Pad / Steering */}
            <div className="grid grid-cols-3 gap-1 w-32 h-32 bg-black/15 backdrop-blur-xs p-1.5 rounded-xl border border-white/10">
              <div />
              <button
                type="button"
                className="bg-white/10 active:bg-amber-400/60 rounded-lg flex items-center justify-center text-white/70 font-black text-lg border border-white/15"
                onTouchStart={() => (engineRef.current as any)?.input?.keys.add('ArrowUp')}
                onTouchEnd={() => (engineRef.current as any)?.input?.keys.delete('ArrowUp')}
                onMouseDown={() => (engineRef.current as any)?.input?.keys.add('ArrowUp')}
                onMouseUp={() => (engineRef.current as any)?.input?.keys.delete('ArrowUp')}
              >
                ▲
              </button>
              <div />
              <button
                type="button"
                className="bg-white/10 active:bg-amber-400/60 rounded-lg flex items-center justify-center text-white/70 font-black text-lg border border-white/15"
                onTouchStart={() => (engineRef.current as any)?.input?.keys.add('ArrowLeft')}
                onTouchEnd={() => (engineRef.current as any)?.input?.keys.delete('ArrowLeft')}
                onMouseDown={() => (engineRef.current as any)?.input?.keys.add('ArrowLeft')}
                onMouseUp={() => (engineRef.current as any)?.input?.keys.delete('ArrowLeft')}
              >
                ◀
              </button>
              <button
                type="button"
                className="bg-white/10 active:bg-amber-400/60 rounded-lg flex items-center justify-center text-white/70 font-black text-xs border border-white/15"
                onTouchStart={() => (engineRef.current as any)?.input?.keys.add('Space')}
                onTouchEnd={() => (engineRef.current as any)?.input?.keys.delete('Space')}
                onMouseDown={() => (engineRef.current as any)?.input?.keys.add('Space')}
                onMouseUp={() => (engineRef.current as any)?.input?.keys.delete('Space')}
              >
                HB
              </button>
              <button
                type="button"
                className="bg-white/10 active:bg-amber-400/60 rounded-lg flex items-center justify-center text-white/70 font-black text-lg border border-white/15"
                onTouchStart={() => (engineRef.current as any)?.input?.keys.add('ArrowRight')}
                onTouchEnd={() => (engineRef.current as any)?.input?.keys.delete('ArrowRight')}
                onMouseDown={() => (engineRef.current as any)?.input?.keys.add('ArrowRight')}
                onMouseUp={() => (engineRef.current as any)?.input?.keys.delete('ArrowRight')}
              >
                ▶
              </button>
              <div />
              <button
                type="button"
                className="bg-white/10 active:bg-amber-400/60 rounded-lg flex items-center justify-center text-white/70 font-black text-lg border border-white/15"
                onTouchStart={() => (engineRef.current as any)?.input?.keys.add('ArrowDown')}
                onTouchEnd={() => (engineRef.current as any)?.input?.keys.delete('ArrowDown')}
                onMouseDown={() => (engineRef.current as any)?.input?.keys.add('ArrowDown')}
                onMouseUp={() => (engineRef.current as any)?.input?.keys.delete('ArrowDown')}
              >
                ▼
              </button>
              <div />
            </div>

            {/* Action Buttons (Enter Car / Hijack & Fire) */}
            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                className="w-16 h-16 bg-blue-600/20 backdrop-blur-xs active:bg-blue-500/50 rounded-full flex items-center justify-center text-white/70 font-black text-xs border border-white/20 shadow-lg"
                onTouchStart={() => {
                  if (engineRef.current) {
                    (engineRef.current as any).input.justPressed.add('KeyF');
                  }
                }}
                onMouseDown={() => {
                  if (engineRef.current) {
                    (engineRef.current as any).input.justPressed.add('KeyF');
                  }
                }}
              >
                CAR
              </button>
              <button
                type="button"
                className="w-20 h-20 bg-red-600/25 backdrop-blur-xs active:bg-red-500/60 rounded-full flex items-center justify-center text-white/80 font-black text-sm border border-white/25 shadow-lg"
                onTouchStart={() => {
                  if (engineRef.current) (engineRef.current as any).input.mouseLeftDown = true;
                }}
                onTouchEnd={() => {
                  if (engineRef.current) (engineRef.current as any).input.mouseLeftDown = false;
                }}
                onMouseDown={() => {
                  if (engineRef.current) (engineRef.current as any).input.mouseLeftDown = true;
                }}
                onMouseUp={() => {
                  if (engineRef.current) (engineRef.current as any).input.mouseLeftDown = false;
                }}
              >
                FIRE
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TITLE SCREEN OVERLAY */}
      {hud.phase === 'TITLE' && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/55 p-4">
          <div className="gta-panel max-w-lg w-full p-6 text-center flex flex-col items-center gap-4">
            <div className="text-xs hud-mono tracking-[0.28em] text-emerald-400 uppercase font-bold">
              LIBERTY 97 • WEBGL 60FPS EDITION
            </div>
            <h1 className="gta-gold-text text-5xl md:text-6xl font-black tracking-wider leading-none m-0">
              GTA: HTML
            </h1>
            <p className="hud-mono text-xs text-slate-300 leading-relaxed max-w-md m-0">
              Roam 2.5D Liberty 97, hijack traffic, drift corners, answer ringing payphones for
              contracts, and hit <span className="text-amber-400 font-bold">$50,000</span> to
              clear the stage.
            </p>

            <div className="w-full grid grid-cols-2 gap-2 text-left bg-black/60 border border-slate-700 p-3 hud-mono text-[11px]">
              <div>
                <span className="text-amber-400 font-bold">WASD / ARROWS</span> Move &amp; Drive
              </div>
              <div>
                <span className="text-amber-400 font-bold">F / ENTER</span> Hijack / Exit Car
              </div>
              <div>
                <span className="text-amber-400 font-bold">SPACE</span> Handbrake Drift
              </div>
              <div>
                <span className="text-amber-400 font-bold">SHIFT</span> Sprint On Foot
              </div>
              <div>
                <span className="text-amber-400 font-bold">1 - 5 / WHEEL</span> Switch Weapons
              </div>
              <div>
                <span className="text-amber-400 font-bold">CTRL / CLICK</span> Fire Weapon
              </div>
              <div>
                <span className="text-amber-400 font-bold">H / B</span> Car Horn / Bomb
              </div>
              <div>
                <span className="text-amber-400 font-bold">Z / P</span> Camera Zoom / Pause
              </div>
            </div>

            <button
              type="button"
              onClick={() => engineRef.current?.startGame()}
              className="gta-btn px-8 py-3 text-xl font-black tracking-widest border-amber-400 text-amber-300 gta-blink"
            >
              PRESS ENTER TO PLAY
            </button>
          </div>
        </div>
      )}

      {/* PAUSE OVERLAY */}
      {hud.phase === 'PAUSED' && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/65 p-4">
          <div className="gta-panel w-80 p-5 text-center flex flex-col gap-3">
            <h2 className="gta-gold-text text-4xl font-black m-0">PAUSED</h2>
            <div className="hud-mono text-xs text-slate-300">
              SCORE: {formattedScore} • x{hud.multiplier} • {hud.fps} FPS
            </div>
            <button
              type="button"
              onClick={() => engineRef.current?.togglePause()}
              className="gta-btn py-2 font-black tracking-wider"
            >
              RESUME [P]
            </button>
            <button
              type="button"
              onClick={() => engineRef.current?.toggleZoom()}
              className="gta-btn py-2 hud-mono text-xs font-bold"
            >
              CAMERA ZOOM: {hud.zoomLabel}
            </button>
            <button
              type="button"
              onClick={() => engineRef.current?.toggleSfx()}
              className="gta-btn py-2 hud-mono text-xs font-bold"
            >
              WEB AUDIO SFX: {hud.sfxEnabled ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() => engineRef.current?.restartStage()}
              className="gta-btn py-2 hud-mono text-xs font-bold border-red-500 text-red-300"
            >
              RESTART STAGE [R]
            </button>
          </div>
        </div>
      )}

      {/* STAGE CLEAR OVERLAY */}
      {hud.phase === 'STAGE_CLEAR' && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/70 p-4">
          <div className="gta-panel max-w-md w-full p-6 text-center flex flex-col gap-4">
            <div className="text-xs hud-mono tracking-[0.25em] text-emerald-400 font-bold">
              LIBERTY 97 COMPLETE
            </div>
            <h2 className="gta-gold-text text-5xl font-black m-0">STAGE CLEAR!</h2>
            <div className="bg-black/70 border border-slate-700 p-3 hud-mono text-sm flex flex-col gap-1">
              <div className="text-amber-300 font-bold">TOTAL SCORE: ${hud.score.toLocaleString()}</div>
              <div className="text-emerald-400 font-bold">MULTIPLIER: x{hud.multiplier}</div>
              <div className="text-slate-300">LIVES REMAINING: {hud.lives}</div>
            </div>
            <div className="flex gap-2 justify-center">
              <button
                type="button"
                onClick={() => engineRef.current?.continueFreeRoam()}
                className="gta-btn px-5 py-2.5 font-black tracking-wider border-emerald-400 text-emerald-300"
              >
                CONTINUE [ENTER]
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.restartStage()}
                className="gta-btn px-5 py-2.5 font-black tracking-wider"
              >
                NEW STAGE
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CRIMINAL RECORD MODAL (WHEN BUSTED) */}
      {hud.criminalRecord && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/80 p-4 z-50">
          <div className="gta-panel max-w-md w-full p-6 text-center flex flex-col gap-4 border-sky-500 shadow-2xl">
            <div className="text-xs hud-mono tracking-[0.25em] text-sky-400 font-bold uppercase">
              LIBERTY 97 POLICE DEPARTMENT — BOOKING
            </div>
            <h2 className="text-4xl md:text-5xl font-black m-0 text-sky-300 uppercase gta-outline">
              {hud.criminalRecord.jailFreeUsed ? 'JAIL FREE RELEASE' : 'BUSTED — ARRESTED'}
            </h2>
            <div className="bg-black/90 border border-slate-700 p-3.5 hud-mono text-xs flex flex-col gap-2 text-left">
              <div className="text-amber-300 font-bold border-b border-slate-700 pb-1.5 flex justify-between">
                <span>CRIMINAL RECORD</span>
                <span className="text-emerald-400">PRECINCT BOOKING</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Pedestrians Run Over:</span>
                <span className="text-white font-bold">{hud.criminalRecord.pedsRunOver}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Vehicles Stolen:</span>
                <span className="text-white font-bold">{hud.criminalRecord.carsStolen}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Bullets Fired:</span>
                <span className="text-white font-bold">{hud.criminalRecord.bulletsFired}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Cops Eliminated:</span>
                <span className="text-white font-bold">{hud.criminalRecord.copsEliminated}</span>
              </div>
              <div className="flex justify-between border-t border-slate-700 pt-1.5 mt-1">
                <span className="text-slate-400">Bail / Penalty:</span>
                <span className="text-red-400 font-bold">
                  {hud.criminalRecord.jailFreeUsed
                    ? 'CARD USED (ZERO BAIL)'
                    : `-$${hud.criminalRecord.bailPaid.toLocaleString()} & Confiscated`}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => engineRef.current?.closeCriminalRecord()}
              className="gta-btn px-6 py-3 font-black tracking-wider border-sky-400 text-sky-300 gta-blink text-base cursor-pointer"
            >
              PAY BAIL &amp; RESPAWN [ENTER]
            </button>
          </div>
        </div>
      )}

      {/* GET OUTTA JAIL FREE CARD BADGE ON HUD */}
      {hud.hasJailFreeCard && hud.phase === 'PLAYING' && !hud.criminalRecord && (
        <div className="absolute top-20 left-3 bg-amber-400 text-black border-2 border-black px-2 py-1 text-xs font-black tracking-wider uppercase hud-mono shadow-md gta-blink">
          🎟️ GET OUTTA JAIL FREE CARD ACTIVE
        </div>
      )}

      {/* WEBGL RESTORATION / FALLBACK MODAL */}
      {initError && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#0d0e12]/95 p-6 z-50">
          <div className="gta-panel max-w-lg w-full p-6 text-center flex flex-col gap-4 border-amber-400 shadow-2xl">
            <div className="text-xs hud-mono tracking-[0.25em] text-amber-400 font-bold uppercase">
              LIBERTY 97 • GRAPHICS SUBSYSTEM
            </div>
            <h2 className="text-3xl md:text-4xl font-black m-0 text-red-400 uppercase gta-outline">
              WEBGL RECOVERY
            </h2>
            <div className="bg-black/90 border border-slate-700 p-3.5 hud-mono text-xs text-slate-300 text-left leading-relaxed flex flex-col gap-2">
              <p className="m-0 text-amber-300 font-bold">
                The browser temporarily restricted WebGL context creation due to a prior context reset.
              </p>
              <p className="m-0 text-slate-400">
                Synthetic context drops have been completely eliminated. Reloading the window resets the browser&apos;s GPU state cleanly.
              </p>
              <div className="text-[10px] text-slate-500 break-all border-t border-slate-800 pt-1.5">
                {initError}
              </div>
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="gta-btn px-6 py-3 font-black tracking-wider border-amber-400 text-amber-300 gta-blink text-base cursor-pointer"
            >
              RELOAD GAME [CLICK]
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
