import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Cpu,
  FileCheck2,
  Navigation,
  Radio,
  Siren,
  Stethoscope,
  Video,
  type LucideIcon,
} from 'lucide-react';

export type HeroScenarioKey =
  | 'sos'
  | 'dispatch'
  | 'response'
  | 'tracking'
  | 'practitioner'
  | 'ai'
  | 'evidence';

export interface HeroScenario {
  key: HeroScenarioKey;
  duration: number;
  rgb: string;
  title: string;
  shortLabel: string;
  accentTextClass: string;
  accentBarClass: string;
  iconBgClass: string;
  icon: LucideIcon;
}

const SCENARIOS: readonly HeroScenario[] = [
  {
    key: 'sos',
    duration: 4.6,
    rgb: '56,189,248',
    title: 'Zero-Install SOS',
    shortLabel: 'Instant SOS',
    accentTextClass: 'text-[var(--color-info)]',
    accentBarClass: 'bg-[var(--color-info)]',
    iconBgClass: 'bg-[var(--color-info-soft)] text-[var(--color-info)]',
    icon: Video,
  },
  {
    key: 'dispatch',
    duration: 4.4,
    rgb: '168,85,247',
    title: 'H3 Dispatch',
    shortLabel: 'Dispatch',
    accentTextClass: 'text-purple-700',
    accentBarClass: 'bg-purple-600',
    iconBgClass: 'bg-purple-500/15 text-purple-700',
    icon: Siren,
  },
  {
    key: 'response',
    duration: 6.2,
    rgb: '244,63,94',
    title: 'Crash Response',
    shortLabel: 'Response',
    accentTextClass: 'text-[var(--color-sos)]',
    accentBarClass: 'bg-[var(--color-sos)]',
    iconBgClass: 'bg-[var(--color-sos-soft)] text-[var(--color-sos)]',
    icon: Activity,
  },
  {
    key: 'tracking',
    duration: 3.6,
    rgb: '245,158,11',
    title: 'Live Tracking',
    shortLabel: 'Live Tracking',
    accentTextClass: 'text-[var(--color-warning)]',
    accentBarClass: 'bg-[var(--color-warning)]',
    iconBgClass: 'bg-[var(--color-warning-soft)] text-[var(--color-warning)]',
    icon: Navigation,
  },
  {
    key: 'practitioner',
    duration: 4.4,
    rgb: '16,185,129',
    title: 'First-Aid Pros',
    shortLabel: 'Volunteers',
    accentTextClass: 'text-[var(--color-success)]',
    accentBarClass: 'bg-[var(--color-success)]',
    iconBgClass: 'bg-[var(--color-success-soft)] text-[var(--color-success)]',
    icon: Stethoscope,
  },
  {
    key: 'ai',
    duration: 3.9,
    rgb: '139,92,246',
    title: 'MILP & Triage',
    shortLabel: 'Optimization',
    accentTextClass: 'text-[var(--color-primary)]',
    accentBarClass: 'bg-[var(--color-primary)]',
    iconBgClass: 'bg-[var(--color-primary-soft)] text-[var(--color-primary)]',
    icon: Cpu,
  },
  {
    key: 'evidence',
    duration: 3.9,
    rgb: '6,182,212',
    title: 'Privacy Masking',
    shortLabel: 'Privacy',
    accentTextClass: 'text-[var(--color-info)]',
    accentBarClass: 'bg-[var(--color-info)]',
    iconBgClass: 'bg-[var(--color-info-soft)] text-[var(--color-info)]',
    icon: FileCheck2,
  },
] as const;

const FADE_DURATION = 1.2;
const PHASE_STARTS: number[] = [];
let totalLoopDuration = 0;
for (const scenario of SCENARIOS) {
  PHASE_STARTS.push(totalLoopDuration);
  totalLoopDuration += scenario.duration;
}
totalLoopDuration += FADE_DURATION;

const ROAD_STRINGS = {
  accepted: 'Claimed',
  triageStarted: 'Triage active',
  liveTrackingSync: 'Live GPS • ETA 3m',
  liveTrackingEta: 'ETA 2 min • 0.8 km',
  crewOnScene: 'Unit 1081 on scene',
  firstAidDone: 'Surgeon on scene',
  emergencySos: 'SOS • H3 Locked',
  unitDispatched: 'Atomic Claim • 1081',
  crashInCorridor: 'Crash at Silk Board ORR',
  practitionerAccepted: 'Volunteer en route',
  aiBrief: 'MILP Rebalance • Ready',
  evidenceSealed: 'Privacy Masking • Active',
  controlRoom: 'ResQNet Ops',
} as const;

// Isometric grid & scene constants
const SBX = 720;
const SBY = 40;
const SBW = 640;
const SBH = 560;
const GLOW_RGB = '244,63,94';
const GLOW_AT: [number, number] = [1040, 300];
const IS = 0.74;
const IOX = 1040;
const IOY = 300;
const BS = 64;
const RW = 26;
const SP = BS + RW;
const H0 = -212;
const RX = [-225, -135, -45, 45, 135, 225] as const;
const EDGE = 246;
const PARK: [number, number] = [2, 2];
const CALL_B: [number, number] = [1, 3];
const CR_B: [number, number] = [1, 0];
const ST_B: [number, number] = [4, 1];
const V0_B: [number, number] = [3, 0];
const V1_B: [number, number] = [4, 3];
const INC: [number, number] = [45, 45];

type Point2D = [number, number];
type LineSegment = [Point2D, Point2D];

interface Building {
  key: number;
  kind: number;
  h: number;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  top: Point2D[];
  right: Point2D[];
  left: Point2D[];
  wl: LineSegment[];
  wu: LineSegment[];
}

interface PathData {
  p: Point2D[];
  seg: number[];
  L: number;
}

interface ResponderPin {
  h: Point2D;
  cur: Point2D;
  ph: number;
  path: PathData | null;
  go: number;
  dur: number;
  st: number;
}

interface TrafficCar {
  r: number;
  v: boolean;
  q: number;
  sp: number;
  p: Point2D;
}

interface RingFx {
  x: number;
  y: number;
  t: number;
  life: number;
  r0: number;
  r1: number;
  col: string;
  a: number;
}

interface FlyerFx {
  x: number;
  y: number;
  vx: number;
  vy: number;
  t: number;
  life: number;
  text: string;
  dot: string;
}

function mkRnd(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function ease(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

function clamp(v: number, a: number, b: number): number {
  return v < a ? a : v > b ? b : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function iso(x: number, y: number, z = 0): Point2D {
  return [IOX + (x - y) * 0.866 * IS, IOY + (x + y) * 0.5 * IS - z * IS];
}

function blk(i: number): number {
  return H0 + i * SP;
}

function bc(b: [number, number]): Point2D {
  return [blk(b[0]) + BS / 2, blk(b[1]) + BS / 2];
}

function poly(ctx: CanvasRenderingContext2D, pts: Point2D[]): void {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i][0], pts[i][1]);
  }
  ctx.closePath();
}

function rr(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function createPath(pts: Point2D[]): PathData {
  let L = 0;
  const seg: number[] = [];
  for (let k = 1; k < pts.length; k++) {
    const d =
      Math.abs(pts[k][0] - pts[k - 1][0]) +
      Math.abs(pts[k][1] - pts[k - 1][1]);
    seg.push(d);
    L += d;
  }
  return { p: pts, seg, L };
}

function along(P: PathData, q: number): [number, number, boolean] {
  let d = clamp(q, 0, 1) * P.L;
  for (let k = 0; k < P.seg.length; k++) {
    if (d <= P.seg[k] || k === P.seg.length - 1) {
      const f = P.seg[k] ? clamp(d / P.seg[k], 0, 1) : 1;
      const a = P.p[k];
      const b = P.p[k + 1];
      return [
        lerp(a[0], b[0], f),
        lerp(a[1], b[1], f),
        Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]),
      ];
    }
    d -= P.seg[k];
  }
  const e = P.p[P.p.length - 1];
  return [e[0], e[1], true];
}

function phaseAt(t: number): number {
  for (let k = SCENARIOS.length - 1; k >= 0; k--) {
    if (t >= PHASE_STARTS[k]) return k;
  }
  return 0;
}

interface CitySceneData {
  buildings: Building[];
  trees: Array<[number, number, number]>;
  pins: ResponderPin[];
  lamps: Point2D[];
  cars: TrafficCar[];
  callPos: Point2D;
  crPos: Point2D;
  stPos: Point2D;
  v0Pos: Point2D;
  v1Pos: Point2D;
  ambPath: PathData;
  volPath: PathData;
  hash: string;
}

function buildCityScene(): CitySceneData {
  const rnd = mkRnd(17);
  const buildings: Building[] = [];
  const trees: Array<[number, number, number]> = [];
  const pins: ResponderPin[] = [];
  const lamps: Point2D[] = [];
  const cars: TrafficCar[] = [];

  const addB = (
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    h: number,
    kind = 0,
  ) => {
    const b: Building = {
      key: x0 + x1 + y0 + y1,
      kind,
      h,
      x0,
      x1,
      y0,
      y1,
      top: [iso(x0, y0, h), iso(x1, y0, h), iso(x1, y1, h), iso(x0, y1, h)],
      right: [iso(x1, y0, 0), iso(x1, y1, 0), iso(x1, y1, h), iso(x1, y0, h)],
      left: [iso(x0, y1, 0), iso(x1, y1, 0), iso(x1, y1, h), iso(x0, y1, h)],
      wl: [],
      wu: [],
    };
    for (let z = 7; z < h - 4; z += 8) {
      for (let v = y0 + 4; v < y1 - 5; v += 7) {
        (rnd() < 0.3 ? b.wl : b.wu).push([iso(x1, v, z), iso(x1, v + 3, z)]);
      }
      for (let v = x0 + 4; v < x1 - 5; v += 7) {
        (rnd() < 0.3 ? b.wl : b.wu).push([iso(v, y1, z), iso(v + 3, y1, z)]);
      }
    }
    buildings.push(b);
  };

  for (let i = 0; i < 5; i++) {
    for (let j = 0; j < 5; j++) {
      const x0 = blk(i);
      const y0 = blk(j);
      const x1 = x0 + BS;
      const y1 = y0 + BS;

      if (i === PARK[0] && j === PARK[1]) {
        for (let k = 0; k < 9; k++) {
          trees.push([
            x0 + 7 + rnd() * (BS - 14),
            y0 + 7 + rnd() * (BS - 14),
            3 + rnd() * 3,
          ]);
        }
        continue;
      }
      if (i === CR_B[0] && j === CR_B[1]) {
        addB(x0 + 8, x1 - 8, y0 + 8, y1 - 8, 74, 2);
        continue;
      }
      if (i === ST_B[0] && j === ST_B[1]) {
        addB(x0 + 6, x1 - 6, y0 + 10, y1 - 18, 22, 3);
        continue;
      }
      if (
        (i === CALL_B[0] && j === CALL_B[1]) ||
        (i === V1_B[0] && j === V1_B[1]) ||
        (i === V0_B[0] && j === V0_B[1]) ||
        j === 4 ||
        i === 0 ||
        (i === 3 && j === 2) ||
        (i === 2 && j === 3) ||
        (i === 3 && j === 3)
      ) {
        const xm = (x0 + x1) / 2;
        const ym = (y0 + y1) / 2;
        addB(x0 + 5, xm - 4, y0 + 5, ym - 4, 10 + rnd() * 7, 1);
        addB(xm + 4, x1 - 5, y0 + 5, ym - 4, 10 + rnd() * 7, 1);
        addB(x0 + 5, xm - 4, ym + 4, y1 - 5, 10 + rnd() * 7, 1);
        addB(xm + 4, x1 - 5, ym + 4, y1 - 5, 10 + rnd() * 7, 1);
        continue;
      }
      if (rnd() < 0.5) {
        const xs = x0 + BS * (0.42 + 0.16 * rnd());
        addB(x0 + 4, xs - 3, y0 + 4, y1 - 4, 18 + rnd() * 26);
        addB(xs + 3, x1 - 4, y0 + 4, y1 - 4, 14 + rnd() * 30);
      } else {
        addB(x0 + 5, x1 - 5, y0 + 5, y1 - 5, 22 + rnd() * 34);
      }
    }
  }

  const callPos: Point2D = [
    blk(CALL_B[0]) + BS * 0.25 + 4,
    blk(CALL_B[1]) + BS * 0.75 - 4,
  ];
  const crPos = bc(CR_B);
  const stPos: Point2D = [blk(ST_B[0]) + BS / 2, blk(ST_B[1]) + BS - 10];
  const ambPath = createPath([
    [stPos[0], RX[2]],
    [RX[1] + 4, RX[2]],
    [RX[1] + 4, callPos[1]],
  ]);
  const v0Pos: Point2D = [blk(V0_B[0]) + BS * 0.75, blk(V0_B[1]) + BS * 0.75];
  const v1Pos: Point2D = [blk(V1_B[0]) + BS * 0.25, blk(V1_B[1]) + BS * 0.25];
  const volPath = createPath([
    [v0Pos[0], v0Pos[1]],
    [v0Pos[0], RX[1]],
    [RX[4], RX[1]],
    [RX[4], v1Pos[1]],
    [v1Pos[0], v1Pos[1]],
  ]);

  const routes: Point2D[][] = [
    [
      [45, -135],
      [45, -20],
      [45, 36],
    ],
    [
      [175, 45],
      [95, 45],
      [54, 45],
    ],
    [
      [-90, 45],
      [-10, 45],
      [36, 45],
    ],
  ];
  const standby: Point2D[] = [
    [-45, -150],
    [-150, 45],
    [-135, -20],
    [135, -190],
    [-200, -45],
    [170, 45],
    [-225, 100],
    [-10, 225],
    [225, 60],
  ];
  for (let k = 0; k < 3; k++) {
    pins.push({
      h: routes[k][0],
      cur: routes[k][0],
      ph: rnd() * 6,
      path: createPath(routes[k]),
      go: [1.9, 2.3, 2.7][k],
      dur: 3.2 + k * 0.3,
      st: 0,
    });
  }
  for (const pt of standby) {
    pins.push({
      h: pt,
      cur: pt,
      ph: rnd() * 6,
      path: null,
      go: 0,
      dur: 0,
      st: 0,
    });
  }

  for (let k = 0; k < 22; k++) {
    const r = RX[Math.floor(rnd() * 6)];
    lamps.push(
      rnd() < 0.5
        ? [r + (rnd() < 0.5 ? -14 : 14), -230 + rnd() * 460]
        : [-230 + rnd() * 460, r + (rnd() < 0.5 ? -14 : 14)],
    );
  }

  let hash = '';
  for (let k = 0; k < 24; k++) {
    hash += '0123456789abcdef'[Math.floor(rnd() * 16)];
  }

  for (let k = 0; k < 9; k++) {
    cars.push({
      r: RX[1 + Math.floor(rnd() * 4)],
      v: rnd() < 0.5,
      q: rnd(),
      sp: (0.05 + rnd() * 0.05) * (rnd() < 0.5 ? -1 : 1),
      p: [0, 0],
    });
  }

  return {
    buildings,
    trees,
    pins,
    lamps,
    cars,
    callPos,
    crPos,
    stPos,
    v0Pos,
    v1Pos,
    ambPath,
    volPath,
    hash,
  };
}

export interface IsometricHeroCanvasProps {
  children?: ReactNode;
  className?: string;
  initialScenarioIndex?: number;
  minimal?: boolean;
}

export function IsometricHeroCanvas({
  children,
  className = '',
  initialScenarioIndex = 0,
  minimal = false,
}: IsometricHeroCanvasProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const clampedStartIndex = Math.max(0, Math.min(SCENARIOS.length - 1, initialScenarioIndex));
  const [activeIndex, setActiveIndex] = useState(clampedStartIndex);
  const [phaseElapsed, setPhaseElapsed] = useState(0);

  const simRef = useRef<{
    t: number;
    now: number;
    lastPh: number;
    fx: RingFx[];
    flyers: FlyerFx[];
    scene: CitySceneData;
    triggerPhaseStart: ((idx: number) => void) | null;
  }>({
    t: PHASE_STARTS[clampedStartIndex] ?? 0,
    now: 0,
    lastPh: clampedStartIndex - 1,
    fx: [],
    flyers: [],
    scene: buildCityScene(),
    triggerPhaseStart: null,
  });

  const handleSelectScenario = (idx: number) => {
    const sim = simRef.current;
    sim.t = PHASE_STARTS[idx] ?? 0;
    sim.lastPh = idx;
    sim.fx = [];
    sim.flyers = [];
    sim.triggerPhaseStart?.(idx);
    setActiveIndex(idx);
    setPhaseElapsed(0);
  };

  useEffect(() => {
    const cv = canvasRef.current;
    const stage = stageRef.current;
    if (!cv || !stage) return;

    const ctx = cv.getContext('2d');
    if (!ctx) return;

    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let dpr = 1;
    let width = 0;
    let height = 0;
    let scaleA = 1;
    let offsetX = 0;
    let offsetY = 0;
    let fadeAlpha = 1;
    let baseCanvas: HTMLCanvasElement | null = null;
    let rafId = 0;
    let lastTimestamp = 0;
    let alive = true;
    const checkDarkTheme = () =>
      document.documentElement.classList.contains('theme-dark');
    const checkHighContrast = () =>
      document.documentElement.classList.contains('theme-high-contrast');

    let isDark = checkDarkTheme();
    let isHighContrast = checkHighContrast();

    const sim = simRef.current;
    const { scene } = sim;

    const ring = (
      x: number,
      y: number,
      r0: number,
      r1: number,
      col: string,
      life: number,
      a: number,
    ) => {
      sim.fx.push({ x, y, t: 0, life, r0, r1, col, a });
    };

    const fly = (
      x: number,
      y: number,
      vy: number,
      text: string,
      dot: string,
      life = 1.6,
    ) => {
      sim.flyers.push({ x, y, vx: 0, vy, t: 0, life, text, dot });
    };

    const startPhase = (k: number) => {
      if (k === 0) {
        const g = iso(scene.callPos[0], scene.callPos[1], 10);
        ring(g[0], g[1] - 10, 4, 30, '56,189,248', 0.9, 0.9);
        fly(g[0], g[1] - 56, -12, ROAD_STRINGS.emergencySos, '56,189,248', 1.6);
      } else if (k === 1) {
        const g = iso(scene.crPos[0], scene.crPos[1], 74);
        ring(g[0], g[1], 6, 34, '168,85,247', 0.9, 0.9);
        fly(
          g[0],
          g[1] - 34,
          -10,
          ROAD_STRINGS.unitDispatched,
          '168,85,247',
          1.6,
        );
      } else if (k === 2) {
        const g = iso(INC[0], INC[1], 0);
        ring(g[0], g[1] - 22, 4, 34, '244,63,94', 0.9, 0.9);
        fly(
          g[0],
          g[1] - 72,
          -12,
          ROAD_STRINGS.crashInCorridor,
          '244,63,94',
          1.8,
        );
      } else if (k === 3) {
        const gCall = iso(scene.callPos[0], scene.callPos[1], 0);
        const gInc = iso(INC[0], INC[1], 0);
        ring(gCall[0], gCall[1] - 12, 6, 32, '245,158,11', 0.9, 0.85);
        ring(gInc[0], gInc[1] - 12, 6, 36, '245,158,11', 0.9, 0.85);
        fly(
          gInc[0],
          gInc[1] - 58,
          -10,
          ROAD_STRINGS.liveTrackingSync,
          '245,158,11',
          1.5,
        );
      } else if (k === 4) {
        const g = iso(scene.v0Pos[0], scene.v0Pos[1], 0);
        ring(g[0], g[1] - 10, 4, 24, '16,185,129', 0.8, 0.8);
        fly(
          g[0],
          g[1] - 40,
          -10,
          ROAD_STRINGS.practitionerAccepted,
          '16,185,129',
          1.6,
        );
      } else if (k === 5) {
        const g = iso(scene.crPos[0], scene.crPos[1], 74);
        ring(g[0], g[1], 6, 34, '139,92,246', 0.9, 0.9);
        fly(g[0], g[1] - 34, -10, ROAD_STRINGS.aiBrief, '139,92,246', 1.6);
      } else if (k === 6) {
        const g = iso(scene.crPos[0], scene.crPos[1], 74);
        ring(g[0], g[1], 6, 34, '6,182,212', 0.9, 0.9);
        fly(
          g[0],
          g[1] - 34,
          -10,
          ROAD_STRINGS.evidenceSealed,
          '6,182,212',
          1.6,
        );
      }
    };

    sim.triggerPhaseStart = startPhase;

    const drawChip = (
      x: number,
      y: number,
      s: string,
      dot: string | null,
      a: number,
      anchor: 'left' | 'right' | 'center' = 'center',
    ) => {
      if (a <= 0) return;
      ctx.font = '600 10px Inter, system-ui, sans-serif';
      const w = ctx.measureText(s).width + (dot ? 26 : 14);
      const h = 19;
      const lx =
        anchor === 'left' ? x : anchor === 'right' ? x - w : x - w / 2;
      ctx.fillStyle = isDark
        ? `rgba(15,23,42,${0.88 * a})`
        : `rgba(245,239,227,${0.95 * a})`;
      rr(ctx, lx, y, w, h, 9.5);
      ctx.fill();
      ctx.strokeStyle = isDark
        ? `rgba(255,255,255,${0.16 * a})`
        : `rgba(120,95,58,${0.22 * a})`;
      ctx.lineWidth = 1;
      rr(ctx, lx, y, w, h, 9.5);
      ctx.stroke();
      if (dot) {
        ctx.fillStyle = `rgba(${dot},${a})`;
        ctx.beginPath();
        ctx.arc(lx + 11, y + h / 2, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = isDark
        ? `rgba(248,250,252,${0.92 * a})`
        : `rgba(15,23,42,${0.9 * a})`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(s, lx + (dot ? 19 : 7), y + h / 2 + 0.5);
      ctx.textBaseline = 'alphabetic';
    };

    const drawText = (
      x: number,
      y: number,
      s: string,
      size: number,
      weight: number,
      color: string,
      align: CanvasTextAlign = 'left',
    ) => {
      ctx.font = `${weight} ${size}px Inter, system-ui, sans-serif`;
      ctx.fillStyle = color;
      ctx.textAlign = align;
      ctx.textBaseline = 'middle';
      ctx.fillText(s, x, y);
      ctx.textBaseline = 'alphabetic';
    };

    const paintBase = (b: CanvasRenderingContext2D) => {
      // Ground plate
      b.fillStyle = isDark
        ? 'rgba(15,23,42,.92)'
        : isHighContrast
          ? 'rgba(241,245,249,.95)'
          : 'rgba(227,215,194,.82)';
      poly(b, [
        iso(-EDGE, -EDGE, 0),
        iso(EDGE, -EDGE, 0),
        iso(EDGE, EDGE, 0),
        iso(-EDGE, EDGE, 0),
      ]);
      b.fill();
      b.strokeStyle = isDark
        ? 'rgba(255,255,255,.07)'
        : isHighContrast
          ? 'rgba(0,0,128,.45)'
          : 'rgba(168,149,118,.48)';
      b.lineWidth = isHighContrast ? 1.4 : 1;
      b.stroke();

      // Roads
      b.fillStyle = isDark
        ? 'rgba(255,255,255,.04)'
        : isHighContrast
          ? 'rgba(203,213,225,.95)'
          : 'rgba(206,193,169,.92)';
      for (const r of RX) {
        poly(b, [
          iso(r - RW / 2, -EDGE, 0),
          iso(r + RW / 2, -EDGE, 0),
          iso(r + RW / 2, EDGE, 0),
          iso(r - RW / 2, EDGE, 0),
        ]);
        b.fill();
        poly(b, [
          iso(-EDGE, r - RW / 2, 0),
          iso(EDGE, r - RW / 2, 0),
          iso(EDGE, r + RW / 2, 0),
          iso(-EDGE, r + RW / 2, 0),
        ]);
        b.fill();
      }

      // Dashed lane markings
      b.strokeStyle = isDark
        ? 'rgba(255,255,255,.08)'
        : isHighContrast
          ? 'rgba(27,36,48,.55)'
          : 'rgba(98,84,64,.32)';
      b.setLineDash([4, 6]);
      b.beginPath();
      for (const r of RX) {
        const a = iso(r, -EDGE, 0);
        const c = iso(r, EDGE, 0);
        const d = iso(-EDGE, r, 0);
        const e = iso(EDGE, r, 0);
        b.moveTo(a[0], a[1]);
        b.lineTo(c[0], c[1]);
        b.moveTo(d[0], d[1]);
        b.lineTo(e[0], e[1]);
      }
      b.stroke();
      b.setLineDash([]);

      // Park patch
      const px = blk(PARK[0]);
      const py = blk(PARK[1]);
      b.fillStyle = isDark ? 'rgba(16,185,129,.12)' : 'rgba(167,243,208,.65)';
      poly(b, [
        iso(px, py, 0),
        iso(px + BS, py, 0),
        iso(px + BS, py + BS, 0),
        iso(px, py + BS, 0),
      ]);
      b.fill();
      b.strokeStyle = isDark ? 'rgba(103,214,147,.14)' : 'rgba(16,185,129,.25)';
      b.beginPath();
      const p0 = iso(px + 8, py + BS / 2, 0);
      const p1 = iso(px + BS - 8, py + BS / 2, 0);
      const p2 = iso(px + BS / 2, py + 8, 0);
      const p3 = iso(px + BS / 2, py + BS - 8, 0);
      b.moveTo(p0[0], p0[1]);
      b.lineTo(p1[0], p1[1]);
      b.moveTo(p2[0], p2[1]);
      b.lineTo(p3[0], p3[1]);
      b.stroke();

      for (const tree of scene.trees) {
        const g = iso(tree[0], tree[1], 0);
        b.fillStyle = isDark ? 'rgba(20,60,44,.9)' : 'rgba(16,185,129,.75)';
        b.beginPath();
        b.arc(g[0], g[1] - tree[2], tree[2] * 1.3, 0, Math.PI * 2);
        b.fill();
        b.fillStyle = isDark ? 'rgba(103,214,147,.2)' : 'rgba(167,243,208,.55)';
        b.beginPath();
        b.arc(g[0] - 1, g[1] - tree[2] - 1, tree[2] * 0.6, 0, Math.PI * 2);
        b.fill();
      }

      for (const lamp of scene.lamps) {
        const g = iso(lamp[0], lamp[1], 0);
        const lg = b.createRadialGradient(g[0], g[1], 0, g[0], g[1], 9);
        lg.addColorStop(
          0,
          isDark ? 'rgba(255,205,140,.16)' : 'rgba(245,158,11,.14)',
        );
        lg.addColorStop(1, 'rgba(255,205,140,0)');
        b.fillStyle = lg;
        b.fillRect(g[0] - 9, g[1] - 9, 18, 18);
      }

      if (minimal) {
        b.save();
        b.globalCompositeOperation = 'destination-out';
        const fadeOut = b.createRadialGradient(1040, 300, 245, 1040, 300, 460);
        fadeOut.addColorStop(0, 'rgba(0,0,0,0)');
        fadeOut.addColorStop(1, 'rgba(0,0,0,0.92)');
        b.fillStyle = fadeOut;
        b.fillRect(-600, -400, 3200, 2000);
        b.restore();
      } else {
        // Soft edge vignette blending seamlessly into card background
        const bgFade = isDark
          ? 'rgba(17,24,39,'
          : isHighContrast
            ? 'rgba(255,255,255,'
            : 'rgba(245,239,227,';
        const gr = b.createRadialGradient(1040, 300, 195, 1040, 300, 440);
        gr.addColorStop(0, `${bgFade}0)`);
        gr.addColorStop(1, `${bgFade}0.98)`);
        b.fillStyle = gr;
        b.fillRect(-600, -400, 3200, 2000);
      }
    };

    const viewX = minimal ? 765 : SBX;
    const viewY = minimal ? 56 : SBY;
    const viewW = minimal ? 550 : SBW;
    const viewH = minimal ? 470 : SBH;

    const resize = () => {
      const rect = stage.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      const cw = Math.max(1, rect.width);
      const ch = Math.max(1, rect.height);
      width = Math.round(cw * dpr);
      height = Math.round(ch * dpr);
      cv.width = width;
      cv.height = height;

      // Center the isometric city strictly inside the stage container
      const k = Math.min(cw / viewW, ch / viewH);
      scaleA = dpr * k;
      offsetX = ((cw - viewW * k) / 2) * dpr - scaleA * viewX;
      offsetY = ((ch - viewH * k) / 2) * dpr - scaleA * viewY;

      baseCanvas = document.createElement('canvas');
      baseCanvas.width = width;
      baseCanvas.height = height;
      const b = baseCanvas.getContext('2d');
      if (!b) return;

      if (!minimal) {
        b.fillStyle = isDark ? '#111827' : isHighContrast ? '#ffffff' : '#f5efe3';
        b.fillRect(0, 0, width, height);
      }

      const gx = offsetX + scaleA * GLOW_AT[0];
      const gy = offsetY + scaleA * GLOW_AT[1];
      const glowGrad = b.createRadialGradient(gx, gy, 0, gx, gy, scaleA * 400);
      glowGrad.addColorStop(0, `rgba(${GLOW_RGB},${isDark ? 0.14 : 0.08})`);
      glowGrad.addColorStop(1, `rgba(${GLOW_RGB},0)`);
      b.fillStyle = glowGrad;
      b.fillRect(0, 0, width, height);

      b.save();
      b.setTransform(scaleA, 0, 0, scaleA, offsetX, offsetY);
      paintBase(b);
      b.restore();
    };

    const drawBox = (
      x0: number,
      y0: number,
      x1: number,
      y1: number,
      h: number,
      top: string,
      right: string,
      left: string,
    ) => {
      ctx.fillStyle = left;
      poly(ctx, [
        iso(x0, y1, 0),
        iso(x1, y1, 0),
        iso(x1, y1, h),
        iso(x0, y1, h),
      ]);
      ctx.fill();
      ctx.fillStyle = right;
      poly(ctx, [
        iso(x1, y0, 0),
        iso(x1, y1, 0),
        iso(x1, y1, h),
        iso(x1, y0, h),
      ]);
      ctx.fill();
      ctx.fillStyle = top;
      poly(ctx, [
        iso(x0, y0, h),
        iso(x1, y0, h),
        iso(x1, y1, h),
        iso(x0, y1, h),
      ]);
      ctx.fill();
    };

    const drawBld = (b: Building, glow: string) => {
      if (isDark) {
        ctx.fillStyle = b.kind === 2 ? '#151a28' : '#121621';
        poly(ctx, b.left);
        ctx.fill();
        ctx.fillStyle = b.kind === 2 ? '#1c2436' : '#191f2d';
        poly(ctx, b.right);
        ctx.fill();
        ctx.fillStyle =
          b.kind === 1 ? '#2a2f3c' : b.kind === 2 ? '#2a3450' : '#252c3d';
        poly(ctx, b.top);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,.08)';
      } else if (isHighContrast) {
        ctx.fillStyle = b.kind === 2 ? '#94a3b8' : '#cbd5e1';
        poly(ctx, b.left);
        ctx.fill();
        ctx.fillStyle = b.kind === 2 ? '#cbd5e1' : '#e2e8f0';
        poly(ctx, b.right);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        poly(ctx, b.top);
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,128,.42)';
      } else {
        ctx.fillStyle = b.kind === 2 ? '#b4a58d' : '#cfc2ac';
        poly(ctx, b.left);
        ctx.fill();
        ctx.fillStyle = b.kind === 2 ? '#d3c7b2' : '#e0d5c2';
        poly(ctx, b.right);
        ctx.fill();
        ctx.fillStyle =
          b.kind === 1 ? '#f7f1e6' : b.kind === 2 ? '#e3d7c2' : '#efe7d8';
        poly(ctx, b.top);
        ctx.fill();
        ctx.strokeStyle = 'rgba(120,95,58,.28)';
      }
      ctx.lineWidth = 0.8;
      ctx.stroke();

      ctx.lineWidth = 1.6;
      ctx.strokeStyle = isDark ? 'rgba(255,255,255,.05)' : 'rgba(100,116,139,.14)';
      ctx.beginPath();
      for (const seg of b.wu) {
        ctx.moveTo(seg[0][0], seg[0][1]);
        ctx.lineTo(seg[1][0], seg[1][1]);
      }
      ctx.stroke();

      ctx.strokeStyle = isDark
        ? b.kind === 2
          ? 'rgba(150,190,255,.7)'
          : 'rgba(255,196,120,.55)'
        : b.kind === 2
          ? 'rgba(56,189,248,.65)'
          : 'rgba(245,158,11,.45)';
      ctx.beginPath();
      for (const seg of b.wl) {
        ctx.moveTo(seg[0][0], seg[0][1]);
        ctx.lineTo(seg[1][0], seg[1][1]);
      }
      ctx.stroke();

      if (b.kind === 2) {
        const tp = iso((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, b.h);
        ctx.strokeStyle = isDark ? 'rgba(255,255,255,.55)' : 'rgba(51,65,85,.6)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(tp[0], tp[1]);
        ctx.lineTo(tp[0], tp[1] - 22);
        ctx.stroke();

        const pl = 0.5 + 0.5 * Math.sin(sim.now * 3);
        ctx.fillStyle = `rgba(${glow},${0.35 + 0.4 * pl})`;
        ctx.beginPath();
        ctx.arc(tp[0], tp[1] - 24, 6 + 2 * pl, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(${glow},1)`;
        ctx.beginPath();
        ctx.arc(tp[0], tp[1] - 24, 2.6, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = isDark ? 'rgba(255,255,255,.4)' : 'rgba(51,65,85,.45)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.ellipse(tp[0] + 14, tp[1] - 6, 6, 3.2, -0.5, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (b.kind === 3) {
        const d0 = iso(b.x1, b.y0 + 8, 0);
        const d1 = iso(b.x1, b.y1 - 8, 0);
        const d2 = iso(b.x1, b.y1 - 8, 14);
        const d3 = iso(b.x1, b.y0 + 8, 14);
        ctx.fillStyle = isDark ? 'rgba(255,255,255,.1)' : 'rgba(15,23,42,.15)';
        poly(ctx, [d0, d1, d2, d3]);
        ctx.fill();
        ctx.strokeStyle = 'rgba(244,63,94,.75)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        const s0 = iso(b.x0, b.y1, b.h - 4);
        const s1 = iso(b.x1, b.y1, b.h - 4);
        ctx.moveTo(s0[0], s0[1]);
        ctx.lineTo(s1[0], s1[1]);
        ctx.stroke();
      }
    };

    const drawVehicle = (
      x: number,
      y: number,
      horiz: boolean,
      body: [string, string, string],
      light: boolean,
    ) => {
      const lx = horiz ? 11 : 5;
      const ly = horiz ? 5 : 11;
      drawBox(x - lx, y - ly, x + lx, y + ly, 8, body[0], body[1], body[2]);
      const g = iso(x, y, 8);
      ctx.fillStyle = '#e11d48';
      ctx.fillRect(g[0] - 4, g[1] - 1, 8, 2.2);
      if (light) {
        const bl = Math.sin(sim.now * 14) > 0;
        const lg = ctx.createRadialGradient(g[0], g[1] - 3, 0, g[0], g[1] - 3, 16);
        lg.addColorStop(
          0,
          bl ? 'rgba(56,189,248,.6)' : 'rgba(244,63,94,.6)',
        );
        lg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = lg;
        ctx.fillRect(g[0] - 16, g[1] - 19, 32, 32);
        ctx.fillStyle = bl ? 'rgba(56,189,248,1)' : 'rgba(244,63,94,1)';
        ctx.beginPath();
        ctx.arc(g[0], g[1] - 3, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const drawPerson = (p: Point2D, col: string, a: number, halo: number) => {
      const g = iso(p[0], p[1], 0);
      ctx.globalAlpha = fadeAlpha * a;
      ctx.fillStyle = isDark ? 'rgba(0,0,0,.4)' : 'rgba(15,23,42,.22)';
      ctx.beginPath();
      ctx.ellipse(g[0], g[1], 5, 2.6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = `rgba(${col},.85)`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(g[0], g[1]);
      ctx.lineTo(g[0], g[1] - 12);
      ctx.stroke();
      if (halo) {
        ctx.fillStyle = `rgba(${col},.22)`;
        ctx.beginPath();
        ctx.arc(g[0], g[1] - 16, 8 + halo, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = `rgba(${col},1)`;
      ctx.beginPath();
      ctx.arc(g[0], g[1] - 16, 4.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = isDark ? 'rgba(10,13,20,.9)' : 'rgba(255,255,255,.95)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.globalAlpha = fadeAlpha;
    };

    const update = (dt: number) => {
      sim.t += dt;
      if (sim.t >= totalLoopDuration) {
        sim.t -= totalLoopDuration;
        sim.lastPh = -1;
      }

      for (let k = sim.fx.length - 1; k >= 0; k--) {
        sim.fx[k].t += dt;
        if (sim.fx[k].t > sim.fx[k].life) sim.fx.splice(k, 1);
      }
      for (let k = sim.flyers.length - 1; k >= 0; k--) {
        const fl = sim.flyers[k];
        fl.t += dt;
        fl.x += fl.vx * dt;
        fl.y += fl.vy * dt;
        if (fl.t > fl.life) sim.flyers.splice(k, 1);
      }

      for (const car of scene.cars) {
        car.q += car.sp * dt;
        if (car.q > 1) car.q -= 1;
        if (car.q < 0) car.q += 1;
      }

      const k = phaseAt(sim.t);
      const lt = sim.t - PHASE_STARTS[k];

      if (sim.t < totalLoopDuration - FADE_DURATION && k !== sim.lastPh) {
        sim.lastPh = k;
        startPhase(k);
        setActiveIndex(k);
      }

      if (k === 2) {
        for (let i = 0; i < 3; i++) {
          const pin = scene.pins[i];
          if (lt >= pin.go && lt - dt < pin.go) {
            const g = iso(pin.h[0], pin.h[1], 0);
            ring(g[0], g[1] - 16, 5, 22, '16,185,129', 0.7, 0.8);
            fly(g[0], g[1] - 44, -10, ROAD_STRINGS.accepted, '16,185,129', 1.2);
          }
        }
        if (lt >= 5.3 && lt - dt < 5.3) {
          const gi = iso(INC[0], INC[1], 0);
          fly(
            gi[0],
            gi[1] - 80,
            -12,
            ROAD_STRINGS.triageStarted,
            '244,63,94',
            1.8,
          );
        }
      }
      if (k === 3 && lt >= 1.6 && lt - dt < 1.6) {
        const gc = iso(scene.callPos[0], scene.callPos[1], 0);
        ring(gc[0], gc[1] - 12, 5, 28, '245,158,11', 0.8, 0.9);
        fly(
          gc[0],
          gc[1] - 46,
          -10,
          ROAD_STRINGS.liveTrackingEta,
          '245,158,11',
          1.5,
        );
      }
      if (k === 1 && lt >= 3.9 && lt - dt < 3.9) {
        const gc = iso(scene.callPos[0], scene.callPos[1], 0);
        ring(gc[0], gc[1] - 8, 8, 36, '168,85,247', 0.9, 0.8);
        fly(
          gc[0],
          gc[1] + 14,
          10,
          ROAD_STRINGS.crewOnScene,
          '168,85,247',
          1.6,
        );
      }
      if (k === 4 && lt >= 3.7 && lt - dt < 3.7) {
        const gv = iso(scene.v1Pos[0], scene.v1Pos[1], 0);
        ring(gv[0], gv[1] - 10, 6, 28, '16,185,129', 0.8, 0.8);
        fly(
          gv[0],
          gv[1] - 40,
          -10,
          ROAD_STRINGS.firstAidDone,
          '16,185,129',
          1.5,
        );
      }
    };

    const drawScene = () => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, width, height);
      if (baseCanvas) ctx.drawImage(baseCanvas, 0, 0);
      ctx.setTransform(scaleA, 0, 0, scaleA, offsetX, offsetY);

      const t = sim.t;
      const k = phaseAt(t);
      const lt = t - PHASE_STARTS[k];
      fadeAlpha =
        t > totalLoopDuration - FADE_DURATION
          ? clamp((totalLoopDuration - t) / FADE_DURATION, 0, 1)
          : 1;
      ctx.globalAlpha = fadeAlpha;

      const gc = iso(scene.callPos[0], scene.callPos[1], 0);
      const gcr = iso(scene.crPos[0], scene.crPos[1], 74);

      if (k <= 1 || t < PHASE_STARTS[2]) {
        const sq = k === 0 ? clamp((lt - 0.6) / 1.4, 0, 1) : 1;
        if (sq > 0) {
          ctx.setLineDash([4, 5]);
          ctx.lineDashOffset = -sim.now * 20;
          ctx.strokeStyle = 'rgba(56,189,248,.78)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          const mx = (gc[0] + gcr[0]) / 2 - 20;
          const my = Math.min(gc[1], gcr[1]) - 40;
          ctx.moveTo(gc[0], gc[1] - 22);
          const n2 = 30;
          for (let i = 1; i <= Math.floor(n2 * sq); i++) {
            const qq = i / n2;
            const u = 1 - qq;
            ctx.lineTo(
              u * u * gc[0] + 2 * u * qq * mx + qq * qq * gcr[0],
              u * u * (gc[1] - 22) + 2 * u * qq * my + qq * qq * (gcr[1] - 24),
            );
          }
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }

      const drawIsoHex = (
        cx: number,
        cy: number,
        radius: number,
        fillStyle: string,
        strokeStyle: string,
        lineWidth = 1.2,
      ) => {
        const pts: Point2D[] = [];
        for (let i = 0; i < 6; i++) {
          const ang = (Math.PI / 3) * i + Math.PI / 6;
          pts.push(
            iso(cx + radius * Math.cos(ang), cy + radius * Math.sin(ang), 0),
          );
        }
        poly(ctx, pts);
        if (fillStyle) {
          ctx.fillStyle = fillStyle;
          ctx.fill();
        }
        if (strokeStyle) {
          ctx.strokeStyle = strokeStyle;
          ctx.lineWidth = lineWidth;
          ctx.stroke();
        }
      };

      // ResQNet H3 Wave 0 + Wave 1 Hexagonal Grid around the crash intersection
      if (k === 1 || k === 2 || k === 3) {
        const hexR = 38;
        const ringAlpha = k === 1 ? clamp(lt / 0.8, 0, 1) * 0.75 : 1;
        drawIsoHex(
          INC[0],
          INC[1],
          hexR,
          `rgba(244,63,94,${0.12 * ringAlpha})`,
          `rgba(244,63,94,${0.68 * ringAlpha})`,
          1.4,
        );
        if (k === 2 || k === 3) {
          const w1Alpha = k === 2 ? ease(clamp((lt - 0.5) / 0.9, 0, 1)) : 0.65;
          const dist = hexR * Math.sqrt(3);
          for (let n = 0; n < 6; n++) {
            const ang = (Math.PI / 3) * n;
            const nx = INC[0] + dist * Math.cos(ang);
            const ny = INC[1] + dist * Math.sin(ang);
            drawIsoHex(
              nx,
              ny,
              hexR,
              `rgba(245,158,11,${0.06 * w1Alpha})`,
              `rgba(245,158,11,${0.36 * w1Alpha})`,
              1,
            );
          }
        }
      }

      // Live Tracking WebSocket telemetry lines (phase 3)
      if (k === 3) {
        const ambNow = along(scene.ambPath, 0.72 + 0.25 * clamp(lt / 3.6, 0, 1));
        const gAmb = iso(ambNow[0], ambNow[1], 8);
        const gInc = iso(INC[0], INC[1], 0);
        ctx.setLineDash([5, 5]);
        ctx.lineDashOffset = -sim.now * 26;
        ctx.strokeStyle = 'rgba(245,158,11,.88)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(gAmb[0], gAmb[1]);
        ctx.lineTo(gc[0], gc[1] - 10);
        ctx.moveTo(gAmb[0], gAmb[1]);
        ctx.lineTo(gInc[0], gInc[1] - 10);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      if (k === 2 || k === 3) {
        const rad = 150 * ease(clamp(((k === 2 ? lt : 6.2) - 0.6) / 1, 0, 1));
        const gi = iso(INC[0], INC[1], 0);
        ctx.fillStyle = 'rgba(244,63,94,.06)';
        ctx.beginPath();
        ctx.ellipse(
          gi[0],
          gi[1],
          rad * 1.2247 * IS,
          rad * 0.7071 * IS,
          0,
          0,
          Math.PI * 2,
        );
        ctx.fill();
        ctx.setLineDash([4, 6]);
        ctx.lineDashOffset = -sim.now * 14;
        ctx.strokeStyle = 'rgba(244,63,94,.52)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.setLineDash([]);
        if (k === 2 && lt > 0.8 && lt < 3) {
          const ra = clamp(1 - (lt - 2.4) / 0.6, 0, 1);
          drawText(
            gi[0] + rad * 0.9 * IS,
            gi[1] - rad * 0.5 * IS,
            'H3 Wave 1 • 500 m',
            8.5,
            700,
            isDark
              ? `rgba(251,113,133,${0.88 * ra})`
              : `rgba(225,29,72,${0.9 * ra})`,
          );
        }
      }

      type RenderItem =
        | { k: number; kind: 'bld'; b: Building }
        | { k: number; kind: 'pin'; r: ResponderPin }
        | { k: number; kind: 'amb'; am: [number, number, boolean] }
        | { k: number; kind: 'vol'; v: Point2D }
        | { k: number; kind: 'inc' }
        | { k: number; kind: 'car'; car: TrafficCar };

      const items: RenderItem[] = [];
      for (const b of scene.buildings) {
        items.push({ k: b.key, kind: 'bld', b });
      }
      for (const P of scene.pins) {
        let pos: Point2D = P.h;
        let stt = 0;
        if (P.path && (k === 2 || k === 3)) {
          const tl = k === 2 ? lt : 6.2;
          if (tl >= 1.2) stt = 1;
          if (tl >= P.go) {
            stt = 2;
            const alongPt = along(P.path, (tl - P.go) / P.dur);
            pos = [alongPt[0], alongPt[1]];
          }
        }
        P.cur = pos;
        P.st = stt;
        items.push({ k: 2 * (pos[0] + pos[1]) + 1, kind: 'pin', r: P });
      }

      const amb: [number, number, boolean] =
        k === 1
          ? along(scene.ambPath, (lt - 0.4) / 3.5)
          : k === 0
            ? [scene.ambPath.p[0][0], scene.ambPath.p[0][1], true]
            : along(scene.ambPath, 1);
      items.push({ k: 2 * (amb[0] + amb[1]) + 1, kind: 'amb', am: amb });

      if (k === 4) {
        const vp = along(scene.volPath, (lt - 0.5) / 3.2);
        items.push({
          k: 2 * (vp[0] + vp[1]) + 1,
          kind: 'vol',
          v: [vp[0], vp[1]],
        });
      }
      if (k === 2 || k === 3) {
        items.push({ k: 2 * (INC[0] + INC[1]) + 2, kind: 'inc' });
      }
      for (const cr of scene.cars) {
        const lane = cr.sp > 0 ? 6 : -6;
        const cq = -EDGE + 2 * EDGE * cr.q;
        const cp: Point2D = cr.v ? [cr.r + lane, cq] : [cq, cr.r + lane];
        cr.p = cp;
        items.push({ k: 2 * (cp[0] + cp[1]) + 1, kind: 'car', car: cr });
      }

      items.sort((a, b) => a.k - b.k);

      const towerGlow =
        k === 5
          ? '139,92,246'
          : k === 6
            ? '6,182,212'
            : k === 1
              ? '168,85,247'
              : '244,63,94';

      for (const it of items) {
        if (it.kind === 'bld') {
          drawBld(it.b, towerGlow);
        } else if (it.kind === 'pin') {
          const r = it.r;
          const col =
            r.st === 2
              ? '16,185,129'
              : r.st === 1
                ? '245,158,11'
                : isDark
                  ? '205,212,224'
                  : '100,116,139';
          const hal = r.st === 1 ? 1.5 * Math.sin(sim.now * 9 + r.ph) : 0;
          drawPerson(r.cur, col, r.st ? 1 : 0.55, r.st ? 1 + hal : 0);
        } else if (it.kind === 'amb') {
          drawVehicle(
            it.am[0],
            it.am[1],
            it.am[2],
            isDark
              ? ['#f3f5f8', '#c9ced8', '#aeb4c0']
              : ['#ffffff', '#e2e8f0', '#cbd5e1'],
            k === 1 || k === 3,
          );
        } else if (it.kind === 'vol') {
          drawPerson(it.v, '16,185,129', 1, 1.2);
        } else if (it.kind === 'car') {
          const cc = it.car;
          const ce = Math.min(1, Math.min(cc.q, 1 - cc.q) * 12);
          ctx.globalAlpha = fadeAlpha * ce;
          drawBox(
            cc.p[0] - (cc.v ? 2 : 3.5),
            cc.p[1] - (cc.v ? 3.5 : 2),
            cc.p[0] + (cc.v ? 2 : 3.5),
            cc.p[1] + (cc.v ? 3.5 : 2),
            3,
            isDark ? '#39415a' : '#64748b',
            isDark ? '#262d40' : '#475569',
            isDark ? '#1d2333' : '#334155',
          );
          const hd = iso(
            cc.p[0] + (cc.v ? 0 : cc.sp > 0 ? 4 : -4),
            cc.p[1] + (cc.v ? (cc.sp > 0 ? 4 : -4) : 0),
            1.5,
          );
          const hg = ctx.createRadialGradient(hd[0], hd[1], 0, hd[0], hd[1], 5);
          hg.addColorStop(0, 'rgba(255,236,200,.45)');
          hg.addColorStop(1, 'rgba(255,236,200,0)');
          ctx.fillStyle = hg;
          ctx.fillRect(hd[0] - 5, hd[1] - 5, 10, 10);
          ctx.fillStyle = 'rgba(255,244,220,.9)';
          ctx.beginPath();
          ctx.arc(hd[0], hd[1], 1.1, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = fadeAlpha;
        } else if (it.kind === 'inc') {
          const gp = iso(INC[0], INC[1], 0);
          const beat = 1 - ((sim.now * 100) / 60) % 1;
          ctx.fillStyle = `rgba(244,63,94,${0.22 * beat + 0.08})`;
          ctx.beginPath();
          ctx.ellipse(
            gp[0],
            gp[1],
            14 + 10 * (1 - beat),
            (14 + 10 * (1 - beat)) * 0.58,
            0,
            0,
            Math.PI * 2,
          );
          ctx.fill();
          ctx.strokeStyle = 'rgba(244,63,94,.95)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(gp[0], gp[1]);
          ctx.lineTo(gp[0], gp[1] - 28);
          ctx.stroke();
          ctx.fillStyle = '#f43f5e';
          ctx.beginPath();
          ctx.arc(gp[0], gp[1] - 34, 8.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.fillStyle = '#fff';
          ctx.fillRect(gp[0] - 1.3, gp[1] - 38.2, 2.6, 8.4);
          ctx.fillRect(gp[0] - 4.2, gp[1] - 35.3, 8.4, 2.6);
        }
      }

      if (k <= 1) {
        const gg = iso(scene.callPos[0], scene.callPos[1], 0);
        const glw = ctx.createRadialGradient(gg[0], gg[1], 0, gg[0], gg[1], 44);
        glw.addColorStop(0, 'rgba(56,189,248,.24)');
        glw.addColorStop(1, 'rgba(56,189,248,0)');
        ctx.fillStyle = glw;
        ctx.beginPath();
        ctx.ellipse(gg[0], gg[1], 44, 26, 0, 0, Math.PI * 2);
        ctx.fill();

        const gh = iso(scene.callPos[0], scene.callPos[1], 16);
        const pl = 0.5 + 0.5 * Math.sin(sim.now * 5);
        ctx.fillStyle = `rgba(56,189,248,${0.25 + 0.25 * pl})`;
        ctx.beginPath();
        ctx.arc(gh[0], gh[1] - 12, 9 + 2 * pl, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = isDark ? 'rgba(16,19,28,.95)' : '#0f172a';
        rr(ctx, gh[0] - 5, gh[1] - 20, 10, 16, 2.5);
        ctx.fill();
        ctx.strokeStyle = 'rgba(56,189,248,1)';
        ctx.lineWidth = 1.3;
        rr(ctx, gh[0] - 5, gh[1] - 20, 10, 16, 2.5);
        ctx.stroke();
        ctx.fillStyle = 'rgba(56,189,248,1)';
        ctx.beginPath();
        ctx.arc(gh[0], gh[1] - 12, 2, 0, Math.PI * 2);
        ctx.fill();
      }

      const lab = iso(scene.crPos[0], scene.crPos[1], 74);
      drawChip(
        lab[0] - 40,
        lab[1] - 62,
        ROAD_STRINGS.controlRoom,
        null,
        0.92,
        'right',
      );

      ctx.globalAlpha = 1;
      for (const e of sim.fx) {
        const pp = e.t / e.life;
        ctx.strokeStyle = `rgba(${e.col},${e.a * (1 - pp)})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(
          e.x,
          e.y,
          e.r0 + (e.r1 - e.r0) * ease(pp),
          0,
          Math.PI * 2,
        );
        ctx.stroke();
      }
      for (const fl of sim.flyers) {
        const fa =
          fl.t < 0.2 ? fl.t / 0.2 : 1 - (fl.t - 0.2) / (fl.life - 0.2);
        drawChip(fl.x, fl.y, fl.text, fl.dot, fa, 'center');
      }
    };

    const frame = (ts: number) => {
      if (!alive) return;
      rafId = requestAnimationFrame(frame);
      const dt = lastTimestamp ? Math.min(0.05, (ts - lastTimestamp) / 1000) : 0;
      lastTimestamp = ts;
      if (document.hidden || !cv.offsetWidth) return;
      sim.now += dt;
      update(dt);
      drawScene();
    };

    resize();

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        resize();
        if (reduced) {
          drawScene();
        }
      });
      resizeObserver.observe(stage);
    }

    // Re-render canvas base layer when light/dark theme toggles
    let themeObserver: MutationObserver | null = null;
    if (typeof MutationObserver !== 'undefined') {
      themeObserver = new MutationObserver(() => {
        const nextDark = checkDarkTheme();
        const nextHC = checkHighContrast();
        if (nextDark !== isDark || nextHC !== isHighContrast) {
          isDark = nextDark;
          isHighContrast = nextHC;
          resize();
          drawScene();
        }
      });
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['class'],
      });
    }

    if (reduced) {
      for (let j = 0; j < 850; j++) {
        sim.now += 0.016;
        update(0.016);
      }
      drawScene();
    } else {
      rafId = requestAnimationFrame(frame);
    }

    const uiTimer = window.setInterval(() => {
      const k = phaseAt(sim.t);
      const lt = Math.max(0, sim.t - PHASE_STARTS[k]);
      setPhaseElapsed(lt);
    }, 80);

    return () => {
      alive = false;
      cancelAnimationFrame(rafId);
      clearInterval(uiTimer);
      resizeObserver?.disconnect();
      themeObserver?.disconnect();
      sim.triggerPhaseStart = null;
    };
  }, []);

  const activeScenario = SCENARIOS[activeIndex] ?? SCENARIOS[0];
  const ActiveIcon = activeScenario.icon;
  const simHash = simRef.current.scene.hash;

  const ambProgress = clamp((phaseElapsed - 0.4) / 3.5, 0.06, 1);
  const alertedCount = phaseElapsed < 1.2 ? 0 : 3;
  const claimedCount = simRef.current.scene.pins
    .slice(0, 3)
    .filter((p) => phaseElapsed >= p.go).length;
  const triageActive = phaseElapsed >= 5.3;

  if (minimal) {
    return (
      <div
        ref={stageRef}
        className={`relative min-h-[340px] w-full overflow-hidden bg-transparent ${className}`}
      >
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 block h-full w-full"
        />
      </div>
    );
  }

  return (
    <div
      className={`w-full rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)] shadow-[var(--shadow-sm)] transition-colors ${className}`}
    >
      <div className="mx-auto px-4 py-6 sm:px-6 lg:py-8">
        <div className="grid items-center gap-6 lg:grid-cols-12">
          {/* Left Column: Hero Copy & Actions */}
          <div className="lg:col-span-5 space-y-5">{children}</div>

          {/* Right Column: Separable Isometric City Animation + Status Overlay */}
          <div className="lg:col-span-7 flex flex-col gap-3">
            <div
              ref={stageRef}
              className="relative min-h-[380px] sm:min-h-[440px] w-full overflow-hidden rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-surface)]"
            >
              {/* Isometric City Canvas */}
              <canvas
                ref={canvasRef}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-0 block h-full w-full"
              />

              {/* Top Overlay: Live Dispatch Badge & Floating Scenario Card */}
              <div className="relative z-10 flex w-full items-start justify-between gap-3 p-3">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface)]/92 px-3 py-1 text-[11px] font-bold text-[var(--color-text)] shadow-[var(--shadow-sm)] backdrop-blur-md">
                  <Radio className="h-3.5 w-3.5 text-[var(--color-sos)] animate-pulse" />
                  Live City Dispatch
                </span>

                <div className="flex flex-col items-end gap-2">
                  <span className="text-[10px] font-extrabold tracking-[0.14em] text-[var(--color-text-secondary)] uppercase">
                    One Corridor • One Network
                  </span>

                  {/* Floating Status Card */}
                  <div className="w-[232px] rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]/95 p-3 text-[var(--color-text)] shadow-[var(--shadow-md)] backdrop-blur-md transition-all duration-300">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${activeScenario.iconBgClass}`}
                      >
                        <ActiveIcon className="h-3.5 w-3.5" />
                      </span>
                      <span className="text-xs font-bold truncate">
                        {activeScenario.title}
                      </span>
                    </div>

                    <div className="mt-2.5">
                      {activeScenario.key === 'sos' && (
                        <div className="space-y-1.5">
                          <div className="relative h-14 overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-2 pt-2">
                            <span className="inline-flex items-center gap-1 text-[9px] font-extrabold text-[var(--color-text)]">
                              <span className="h-1.5 w-1.5 rounded-full bg-[var(--color-sos)] animate-ping" />
                              LIVE
                            </span>
                            <div className="mt-2 flex items-end justify-between gap-1 px-1">
                              {[18, 28, 22, 34, 24, 30, 20].map((h, i) => (
                                <span
                                  key={i}
                                  className="w-4 rounded-t-xs bg-[var(--color-border)]"
                                  style={{ height: `${h}px` }}
                                />
                              ))}
                            </div>
                          </div>
                          <p className="text-[10px] font-semibold text-[var(--color-text-secondary)]">
                            Zero login • GPS ±6 m • H3 Locked
                          </p>
                        </div>
                      )}

                      {activeScenario.key === 'dispatch' && (
                        <div className="space-y-1.5">
                          <p className="text-[11px] font-bold">
                            Unit KA-01-EM-1081
                          </p>
                          <p className="text-[10px] font-semibold text-[var(--color-text-secondary)]">
                            {phaseElapsed < 3.9
                              ? 'En route to crash site'
                              : 'Crew on scene'}
                          </p>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-surface-subtle)]">
                            <div
                              className="h-full rounded-full bg-purple-600 transition-all duration-150"
                              style={{ width: `${Math.round(ambProgress * 100)}%` }}
                            />
                          </div>
                          <p className="text-[10px] font-semibold text-[var(--color-text-secondary)]">
                            Optional scene details synced
                          </p>
                        </div>
                      )}

                      {activeScenario.key === 'response' && (
                        <div className="space-y-2">
                          <div className="grid grid-cols-3 gap-1.5">
                            <div>
                              <p className="text-[8px] font-bold text-[var(--color-text-secondary)] uppercase">
                                Alerted
                              </p>
                              <p className="text-base font-extrabold text-[var(--color-warning)]">
                                {alertedCount}
                              </p>
                            </div>
                            <div>
                              <p className="text-[8px] font-bold text-[var(--color-text-secondary)] uppercase">
                                Claimed
                              </p>
                              <p className="text-base font-extrabold text-[var(--color-success)]">
                                {claimedCount}
                              </p>
                            </div>
                            <div>
                              <p className="text-[8px] font-bold text-[var(--color-text-secondary)] uppercase">
                                Triage
                              </p>
                              <p className="text-sm font-extrabold text-[var(--color-sos)] pt-0.5">
                                {triageActive ? 'Active' : '--'}
                              </p>
                            </div>
                          </div>
                          <p className="text-[10px] font-semibold text-[var(--color-text-secondary)]">
                            Atomic claim • zero double dispatch
                          </p>
                        </div>
                      )}

                      {activeScenario.key === 'tracking' && (
                        <div className="space-y-1.5">
                          {[
                            { label: 'KA-01-EM-1081', val: 'ETA 2 min', t: 0.2 },
                            { label: 'Trauma Volunteer', val: '420 m away', t: 0.7 },
                            { label: 'WebSocket GPS', val: '2s sync', t: 1.2 },
                          ].map((row) => {
                            const active = phaseElapsed >= row.t;
                            return (
                              <div
                                key={row.label}
                                className={`flex items-center justify-between text-[10px] transition-opacity duration-300 ${
                                  active ? 'opacity-100' : 'opacity-35'
                                }`}
                              >
                                <span className="flex items-center gap-1.5 font-bold">
                                  <span className="h-2 w-2 rounded-full bg-[var(--color-warning)]" />
                                  {row.label}
                                </span>
                                <span className="font-bold text-[var(--color-warning)]">
                                  {row.val}
                                </span>
                              </div>
                            );
                          })}
                          <p className="pt-0.5 text-[10px] font-semibold text-[var(--color-text-secondary)]">
                            Bystander &amp; Ops track live movement
                          </p>
                        </div>
                      )}

                      {activeScenario.key === 'practitioner' && (
                        <div className="space-y-2">
                          <p className="text-[11px] font-bold">
                            Trauma Volunteer • 0.4 km
                          </p>
                          <div className="flex items-center justify-between gap-1">
                            {[
                              { label: 'Accepted', t: 0.2 },
                              { label: 'En route', t: 1.0 },
                              { label: 'On scene', t: 3.7 },
                            ].map((step) => {
                              const on = phaseElapsed >= step.t;
                              return (
                                <div
                                  key={step.label}
                                  className="flex flex-col items-center gap-1"
                                >
                                  <span
                                    className={`h-2.5 w-2.5 rounded-full transition-colors ${
                                      on
                                        ? 'bg-[var(--color-success)]'
                                        : 'bg-[var(--color-surface-subtle)]'
                                    }`}
                                  />
                                  <span
                                    className={`text-[9px] font-bold ${
                                      on
                                        ? 'text-[var(--color-text)]'
                                        : 'text-[var(--color-text-secondary)]/55'
                                    }`}
                                  >
                                    {step.label}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                          <p className="text-[10px] font-semibold text-[var(--color-text-secondary)]">
                            Wave 1 escalates verified volunteers
                          </p>
                        </div>
                      )}

                      {activeScenario.key === 'ai' && (
                        <div className="space-y-2">
                          <div className="flex h-4 items-center gap-1">
                            {[0.4, 0.9, 0.6, 1, 0.7, 0.85, 0.5, 0.95, 0.6, 0.4].map(
                              (amp, i) => (
                                <span
                                  key={i}
                                  className="w-1.5 rounded-full bg-[var(--color-primary)]/80 animate-pulse"
                                  style={{
                                    height: `${Math.round(amp * 14)}px`,
                                    animationDelay: `${i * 70}ms`,
                                  }}
                                />
                              ),
                            )}
                          </div>
                          <div className="space-y-1">
                            {[
                              { w: '92%', delay: 0.6 },
                              { w: '70%', delay: 0.9 },
                              { w: '84%', delay: 1.2 },
                            ].map((bar, idx) => (
                              <div
                                key={idx}
                                className="h-1.5 rounded-full bg-[var(--color-surface-subtle)] transition-all duration-500"
                                style={{
                                  width: phaseElapsed >= bar.delay ? bar.w : '12%',
                                }}
                              />
                            ))}
                          </div>
                          {phaseElapsed >= 2.1 && (
                            <span className="inline-block rounded-full bg-[var(--color-primary-soft)] px-2.5 py-0.5 text-[10px] font-bold text-[var(--color-primary)]">
                              ✓ MILP fleet rebalance ready
                            </span>
                          )}
                        </div>
                      )}

                      {activeScenario.key === 'evidence' && (
                        <div className="space-y-1.5">
                          <p className="text-[11px] font-bold">
                            Incident Closure Masking
                          </p>
                          <p className="font-mono text-[9px] text-[var(--color-text-secondary)] truncate">
                            Token #{simHash.slice(0, Math.floor(clamp((phaseElapsed - 0.3) / 1.6, 0, 1) * 16))}
                          </p>
                          {phaseElapsed >= 2.1 && (
                            <span className="inline-block rounded-full bg-[var(--color-info-soft)] px-2.5 py-0.5 text-[10px] font-bold text-[var(--color-info)]">
                              ✓ Coordinates &amp; phone masked
                            </span>
                          )}
                          <p className="text-[10px] font-semibold text-[var(--color-text-secondary)]">
                            Signed media URLs expire on close
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Bottom Scenario Tabs & Progress Indicators */}
            <div
              role="tablist"
              aria-label="Road safety dispatch scenarios"
              className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-7"
            >
              {SCENARIOS.map((scenario, idx) => {
                const isActive = idx === activeIndex;
                const isPast = idx < activeIndex;
                const progressPct = isPast
                  ? 100
                  : isActive
                    ? clamp((phaseElapsed / scenario.duration) * 100, 0, 100)
                    : 0;

                return (
                  <button
                    key={scenario.key}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => handleSelectScenario(idx)}
                    className="group flex cursor-pointer flex-col items-start gap-1.5 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-[var(--color-surface-subtle)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-info)]"
                  >
                    <span
                      className={`text-[9px] font-extrabold tracking-wider uppercase transition-colors ${
                        isActive
                          ? scenario.accentTextClass
                          : 'text-[var(--color-text-secondary)] group-hover:text-[var(--color-text)]'
                      }`}
                    >
                      {scenario.shortLabel}
                    </span>
                    <span className="h-1 w-full overflow-hidden rounded-full bg-[var(--color-surface-subtle)]">
                      <span
                        className={`block h-full rounded-full transition-[width] duration-100 ${scenario.accentBarClass}`}
                        style={{ width: `${progressPct}%` }}
                      />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default IsometricHeroCanvas;
