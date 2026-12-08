/**
 * Procedural 3D model of the OLF-4 linear filling and capping monoblock
 * (no external models). Every moving part reads the latest simulation
 * snapshot in useFrame. The scene never computes controller outputs.
 */
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Html, OrbitControls } from '@react-three/drei';
import { createContext, useContext, useEffect, useMemo, useRef, type ComponentRef, type ReactNode, type RefObject } from 'react';
import * as THREE from 'three';
import { G, GROUPS, HEADS, HEAD_LIST, LAYOUT, LINE_END_X, MECHANICS, RECIPES, slotX, stationX, tagN, type Recipe, type SimSnapshot } from '@autoline/contracts';
import { runtime } from '../runtime/runtime.ts';
import type { Prefs } from '../runtime/prefs.ts';
import type { ComponentId } from './components.ts';

type OrbitControlsImpl = ComponentRef<typeof OrbitControls>;

export type CameraPreset = 'iso' | 'top' | 'operator' | 'maintenance';

const MID = LINE_END_X / 2;
const PRESETS: Record<CameraPreset, { pos: [number, number, number]; target: [number, number, number] }> = {
  iso: { pos: [MID + 2.0, 2.15, 2.65], target: [MID, 0.95, -0.05] },
  top: { pos: [MID, 4.3, 0.35], target: [MID, 0.9, 0] },
  operator: { pos: [MID, 1.4, 1.75], target: [MID, 1.02, -0.05] },
  maintenance: { pos: [-1.35, 1.65, 1.35], target: [0.6, 1.0, -0.1] },
};

/** Table top (bottles stand here). */
const TOP = 0.9;
const POOL = 64;
const FRONT_Z = 0.36;
const BACK_Z = -0.42;
const REJECT_Z = 0.12;

const MAT = {
  steel: new THREE.MeshStandardMaterial({ color: '#c4cad0', metalness: 0.75, roughness: 0.28 }),
  steelDark: new THREE.MeshStandardMaterial({ color: '#8e979f', metalness: 0.7, roughness: 0.35 }),
  graphite: new THREE.MeshStandardMaterial({ color: '#2f353b', metalness: 0.3, roughness: 0.6 }),
  slat: new THREE.MeshStandardMaterial({ color: '#3b4248', metalness: 0.2, roughness: 0.7 }),
  floor: new THREE.MeshStandardMaterial({ color: '#b6bcc2', roughness: 0.95 }),
  guard: new THREE.MeshPhysicalMaterial({ color: '#dfe8ee', transparent: true, opacity: 0.14, roughness: 0.05, metalness: 0, side: THREE.DoubleSide, depthWrite: false }),
  guardEdge: new THREE.MeshStandardMaterial({ color: '#9aa3ab', metalness: 0.6, roughness: 0.35 }),
  bottle: new THREE.MeshPhysicalMaterial({ color: '#8a4b14', transparent: true, opacity: 0.55, roughness: 0.15, metalness: 0, depthWrite: false }),
  cap: new THREE.MeshStandardMaterial({ color: '#f1f2f3', roughness: 0.5 }),
  cell: new THREE.MeshStandardMaterial({ color: '#4a5259', metalness: 0.4, roughness: 0.5 }),
  rubber: new THREE.MeshStandardMaterial({ color: '#1f2327', roughness: 0.9 }),
  tray: new THREE.MeshStandardMaterial({ color: '#7b5a52', roughness: 0.7, side: THREE.DoubleSide }),
  lens: new THREE.MeshStandardMaterial({ color: '#0f1418', metalness: 0.2, roughness: 0.1 }),
  hose: new THREE.MeshStandardMaterial({ color: '#e8e2d2', roughness: 0.6, transparent: true, opacity: 0.85 }),
};

export interface CellSceneProps {
  preset: CameraPreset;
  presetNonce: number;
  prefs: Prefs;
  selected: ComponentId | null;
  onSelect: (id: ComponentId | null) => void;
  onHover: (id: ComponentId | null) => void;
  snap: SimSnapshot;
}

/**
 * drei <Html> labels portal into a layer this component owns. Without a fixed
 * target, drei follows the event-connected element, which changes during canvas
 * teardown and makes label cleanup remove a node twice.
 */
const LabelLayer = createContext<RefObject<HTMLDivElement | null> | null>(null);

export function recipeOf(s: SimSnapshot): Recipe {
  return s.batch?.recipe ?? (s.gmp.batch ? RECIPES[s.gmp.batch.recipeId] : RECIPES['R-100']);
}

function bottleDims(r: Recipe): { radius: number; height: number } {
  if (r.fillVolumeMl >= 180) return { radius: 0.034, height: 0.165 };
  if (r.fillVolumeMl >= 90) return { radius: 0.03, height: 0.135 };
  return { radius: 0.026, height: 0.112 };
}

export function CellScene(props: CellSceneProps) {
  const layer = useRef<HTMLDivElement>(null);
  return (
    <div className="scene-wrap">
      <div ref={layer} className="scene-label-layer" aria-hidden />
      <LabelLayer.Provider value={layer}>
        <Canvas
          shadows
          dpr={[1, 1.75]}
          camera={{ position: PRESETS.iso.pos, fov: 38, near: 0.03, far: 60 }}
          onPointerMissed={() => props.onSelect(null)}
          gl={{ antialias: true, preserveDrawingBuffer: true }}
          aria-label="3D view of the simulated oral liquid filling and capping line"
        >
          <color attach="background" args={['#c3c9cf']} />
          <fog attach="fog" args={['#c3c9cf', 8, 20]} />
          <hemisphereLight args={['#f4f6f8', '#8d949b', 1.1]} />
          <directionalLight
            position={[3, 5, 3]}
            intensity={1.55}
            castShadow
            shadow-mapSize={[1536, 1536]}
            shadow-camera-left={-3}
            shadow-camera-right={4}
            shadow-camera-top={3}
            shadow-camera-bottom={-3}
            shadow-bias={-0.0004}
          />
          <directionalLight position={[-3, 3, -4]} intensity={0.45} />
          <CameraRig preset={props.preset} nonce={props.presetNonce} reduced={props.prefs.reducedMotion} />
          <Floor />
          <Machine {...props} />
        </Canvas>
      </LabelLayer.Provider>
    </div>
  );
}

function CameraRig({ preset, nonce, reduced }: { preset: CameraPreset; nonce: number; reduced: boolean }) {
  const controls = useRef<OrbitControlsImpl>(null);
  const { camera } = useThree();
  const goal = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);

  useEffect(() => {
    const p = PRESETS[preset];
    const g = { pos: new THREE.Vector3(...p.pos), target: new THREE.Vector3(...p.target) };
    if (reduced || !controls.current) {
      camera.position.copy(g.pos);
      controls.current?.target.copy(g.target);
      controls.current?.update();
      goal.current = null;
    } else {
      goal.current = g;
    }
  }, [preset, nonce, reduced, camera]);

  useFrame((_, dt) => {
    const g = goal.current;
    const c = controls.current;
    if (!g || !c) return;
    const k = 1 - Math.exp(-dt * 6);
    camera.position.lerp(g.pos, k);
    c.target.lerp(g.target, k);
    c.update();
    if (camera.position.distanceTo(g.pos) < 0.005) goal.current = null;
  });

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      target={PRESETS.iso.target}
      enableDamping={!reduced}
      maxPolarAngle={Math.PI / 2.05}
      minDistance={0.5}
      maxDistance={9}
      onStart={() => (goal.current = null)}
    />
  );
}

function Floor() {
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} receiveShadow material={MAT.floor}>
        <planeGeometry args={[30, 30]} />
      </mesh>
      {[1.25, -1.05].map((z) => (
        <mesh key={z} rotation-x={-Math.PI / 2} position={[MID, 0.002, z]}>
          <planeGeometry args={[6.4, 0.05]} />
          <meshStandardMaterial color="#d9a21b" />
        </mesh>
      ))}
    </group>
  );
}

function Pick({ id, children, onSelect, onHover }: { id: ComponentId; children: ReactNode; onSelect: (id: ComponentId) => void; onHover: (id: ComponentId | null) => void }) {
  return (
    <group
      onClick={(e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation();
        onSelect(id);
      }}
      onPointerOver={(e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation();
        onHover(id);
        document.body.style.cursor = 'pointer';
      }}
      onPointerOut={() => {
        onHover(null);
        document.body.style.cursor = '';
      }}
    >
      {children}
    </group>
  );
}

function Label({ position, title, lines, show, alert }: { position: [number, number, number]; title: string; lines?: string[] | undefined; show: boolean; alert?: boolean }) {
  const layer = useContext(LabelLayer);
  if (!show) return null;
  return (
    <Html position={position} center {...(layer ? { portal: layer as RefObject<HTMLElement> } : {})} zIndexRange={[10, 0]} style={{ pointerEvents: 'none' }}>
      <div className={`scene-label${alert ? ' alert' : ''}`}>
        <b>{title}</b>
        {lines?.map((l) => (
          <span key={l}>{l}</span>
        ))}
      </div>
    </Html>
  );
}

// ------------------------------------------------------------------ machine

function Machine(props: CellSceneProps) {
  const { prefs, snap: s } = props;
  const P = { onSelect: (id: ComponentId) => props.onSelect(id), onHover: props.onHover };
  const io = prefs.showIoOverlay;
  const i = s.inputs;
  const o = s.outputs;
  const tf = (b: boolean) => (b ? '1' : '0');
  const has = (id: string) => s.activeAlarmIds.includes(id as never);
  const nums = (prefix: 'AI_TareIn' | 'AI_Gross' | 'AI_CapTorque') => HEAD_LIST.map((h) => i[tagN(prefix, h)].toFixed(1)).join(' · ');
  const r = recipeOf(s);
  const lblY = TOP + 0.62;

  return (
    <group>
      <Base />
      <Pick id="index" {...P}>
        <PitchConveyor />
      </Pick>
      <Label position={[slotX(0, 1) - 0.25, TOP + 0.12, 0.2]} title="M1 Index" show={prefs.showLabels} alert={has('ALM-003') || has('ALM-004')} lines={io ? [`Start ${tf(o.DO_IndexStart)} · InPos ${tf(i.DI_IndexInPosition)}`] : undefined} />

      <Pick id="infeed" {...P}>
        <Infeed />
      </Pick>
      <Label position={[-0.6, TOP + 0.3, 0]} title="IF Infeed" show={prefs.showLabels} alert={has('ALM-014') || has('ALM-018')} lines={io ? [`Enable ${tf(o.DO_InfeedEnable)} · OK ${tf(i.DI_InfeedBottlesOK)}`] : [`${Math.floor(s.plant.infeedQueue)} waiting`]} />

      <Pick id="tare-in" {...P}>
        <LoadCells g={G.TARE_IN} />
      </Pick>
      <Label position={[stationX(G.TARE_IN), lblY - 0.28, 0.12]} title="WT Tare-in" show={prefs.showLabels} alert={has('ALM-017')} lines={io ? [`${nums('AI_TareIn')} g`] : undefined} />

      <Pick id="filler" {...P}>
        <Filler liquid={r.liquidColor} />
      </Pick>
      <Label position={[stationX(G.FILL), lblY, 0]} title="FS Fill" show={prefs.showLabels} alert={has('ALM-006') || has('ALM-021') || has('ALM-010') || has('ALM-011')} lines={io ? [`Dive ${tf(o.DO_NozzleDive)} · Down ${tf(i.DI_NozzleBeamDown)}`, `Vol ${HEAD_LIST.map((h) => o[tagN('AO_PumpVolume', h)].toFixed(1)).join(' · ')} mL`] : undefined} />

      <Pick id="tank" {...P}>
        <Tank liquid={r.liquidColor} />
      </Pick>
      <Label position={[stationX(G.FILL), TOP + 0.95, BACK_Z - 0.2]} title={`T1 Tank ${s.plant.tankPct.toFixed(0)} %`} show={prefs.showLabels} alert={has('ALM-012') || has('ALM-013')} lines={io ? [`Inlet ${tf(o.DO_TankInletValve)}`] : undefined} />

      <Pick id="capper" {...P}>
        <Capper />
      </Pick>
      <Label position={[stationX(G.CAP), lblY, 0]} title="CP Cap" show={prefs.showLabels} alert={has('ALM-007')} lines={io ? [`Down ${tf(i.DI_CapperDown)} · Spin ${tf(o.DO_CapperSpin)}`, `${nums('AI_CapTorque')} N·cm`] : undefined} />

      <Pick id="cap-feed" {...P}>
        <CapFeeder />
      </Pick>
      <Label position={[stationX(G.CAP) + 0.25, TOP + 0.95, BACK_Z - 0.05]} title={`CF Caps ${Math.floor(s.plant.capChute)}`} show={prefs.showLabels} alert={has('ALM-016')} />

      <Pick id="tare-out" {...P}>
        <LoadCells g={G.TARE_OUT} />
      </Pick>
      <Label position={[stationX(G.TARE_OUT), lblY - 0.28, 0.12]} title="WG Tare-out" show={prefs.showLabels} alert={has('ALM-017')} lines={io ? [`${nums('AI_Gross')} g`] : undefined} />

      <Pick id="vision" {...P}>
        <Vision />
      </Pick>
      <Label position={[stationX(G.VISION), lblY - 0.05, 0.2]} title="CAM Vision" show={prefs.showLabels} alert={has('ALM-019')} lines={io ? [`OK ${HEAD_LIST.map((h) => tf(i[tagN('DI_VisCapOK', h)])).join('')}`] : undefined} />

      <Pick id="reject" {...P}>
        <Reject />
      </Pick>
      <Label position={[stationX(G.DISCHARGE), TOP + 0.05, REJECT_Z + 0.42]} title={`RJ Reject ${s.plant.rejectTray}`} show={prefs.showLabels} alert={has('ALM-008')} lines={io ? [`Confirm ${tf(i.DI_RejectConfirm)} · Home ${tf(i.DI_RejectPushersHome)}`] : undefined} />

      <Pick id="outfeed" {...P}>
        <Outfeed />
      </Pick>
      <Label position={[LINE_END_X + 0.55, TOP + 0.25, 0]} title={`OF Outfeed ${Math.round(s.plant.outfeedCount)}`} show={prefs.showLabels} alert={has('ALM-009') || has('ALM-015')} lines={io ? [`Count ${tf(i.DI_OutfeedCount)} · Full ${tf(i.DI_OutfeedFull)}`] : undefined} />

      {prefs.showGuards ? (
        <Pick id="guard" {...P}>
          <Guards open={!i.DI_DoorsClosed} />
        </Pick>
      ) : null}
      <Label position={[MID, TOP + 0.98, FRONT_Z]} title="GD Guard doors" show={prefs.showLabels && (!i.DI_DoorsClosed || io)} alert={!i.DI_DoorsClosed} lines={io ? [`Closed ${tf(i.DI_DoorsClosed)} · E-stop ok ${tf(i.DI_EStopHealthy)}`] : undefined} />

      <Pick id="beacon" {...P}>
        <Beacon />
      </Pick>
      <Pick id="hmi" {...P}>
        <OperatorPanel />
      </Pick>

      <Bottles />
      {prefs.showTracking ? <RegisterMarkers /> : null}
      <SelectionMarker selected={props.selected} />
    </group>
  );
}

// -------------------------------------------------------------------- parts

function Base() {
  const x0 = -0.25;
  const x1 = LINE_END_X + 0.05;
  return (
    <group>
      <mesh position={[(x0 + x1) / 2, (TOP - 0.03) / 2, -0.03]} castShadow receiveShadow material={MAT.steel}>
        <boxGeometry args={[x1 - x0, TOP - 0.03, 0.72]} />
      </mesh>
      <mesh position={[(x0 + x1) / 2, TOP - 0.015, -0.03]} receiveShadow material={MAT.steelDark}>
        <boxGeometry args={[x1 - x0 + 0.02, 0.03, 0.74]} />
      </mesh>
      {/* cabinet door seams */}
      {Array.from({ length: 6 }, (_, k) => x0 + ((k + 1) * (x1 - x0)) / 7).map((x) => (
        <mesh key={x} position={[x, 0.45, 0.335]}>
          <boxGeometry args={[0.004, 0.7, 0.004]} />
          <meshStandardMaterial color="#7d868e" />
        </mesh>
      ))}
      {/* feet */}
      {[x0 + 0.08, x1 - 0.08].flatMap((x) =>
        [0.28, -0.34].map((z) => (
          <mesh key={`${x}${z}`} position={[x, 0.03, z]} material={MAT.rubber}>
            <cylinderGeometry args={[0.03, 0.035, 0.06, 12]} />
          </mesh>
        )),
      )}
    </group>
  );
}

function slatTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 16;
  const g = c.getContext('2d')!;
  g.fillStyle = '#3b4248';
  g.fillRect(0, 0, 64, 16);
  g.fillStyle = '#262b30';
  for (let x = 0; x < 64; x += 16) g.fillRect(x, 0, 2, 16);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** One texture repeat = 4 pitches, so the slats move exactly one repeat per index. */
function PitchConveyor() {
  const x0 = -1.15;
  const x1 = LINE_END_X + 0.05;
  const len = x1 - x0;
  const tex = useMemo(() => {
    const t = slatTexture();
    t.repeat.set(len / (LAYOUT.pitch * HEADS), 1);
    return t;
  }, [len]);
  const mat = useRef<THREE.MeshStandardMaterial>(null);
  const travel = useRef(0);
  const last = useRef(1);
  useFrame(() => {
    const p = runtime.latest().plant.indexProgress;
    if (p < last.current) travel.current += 1;
    last.current = p;
    if (mat.current?.map) mat.current.map.offset.x = -(travel.current + Math.min(p, 1));
  });
  return (
    <group>
      <mesh position={[(x0 + x1) / 2, TOP + 0.004, 0]} receiveShadow>
        <boxGeometry args={[len, 0.008, LAYOUT.beltWidth]} />
        <meshStandardMaterial ref={mat} map={tex} roughness={0.85} />
      </mesh>
      {/* guide rails */}
      {[1, -1].map((sgn) => (
        <mesh key={sgn} position={[(x0 + x1) / 2, TOP + 0.05, sgn * (LAYOUT.beltWidth / 2 + 0.006)]} material={MAT.steel} castShadow>
          <boxGeometry args={[len, 0.012, 0.006]} />
        </mesh>
      ))}
      {/* servo motor at the infeed end */}
      <mesh position={[x0 + 0.1, TOP - 0.12, 0.17]} rotation-x={Math.PI / 2} material={MAT.graphite} castShadow>
        <cylinderGeometry args={[0.045, 0.045, 0.16, 20]} />
      </mesh>
    </group>
  );
}

function Infeed() {
  const group = useRef<THREE.Group>(null);
  useFrame(() => {
    const n = Math.min(10, Math.floor(runtime.latest().plant.infeedQueue / 4));
    group.current?.children.forEach((c, k) => (c.visible = k < n));
  });
  return (
    <group>
      <mesh position={[-0.7, TOP / 2, 0]} material={MAT.steel} castShadow>
        <boxGeometry args={[0.9, TOP, 0.3]} />
      </mesh>
      <group ref={group}>
        {Array.from({ length: 10 }, (_, k) => (
          <mesh key={k} position={[-0.3 - k * 0.08, TOP + 0.05, 0]} material={MAT.bottle}>
            <cylinderGeometry args={[0.026, 0.026, 0.1, 14]} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

function LoadCells({ g }: { g: number }) {
  return (
    <group>
      {HEAD_LIST.map((h) => (
        <group key={h} position={[slotX(g, h), TOP, 0]}>
          <mesh position={[0, 0.001, 0]} material={MAT.cell}>
            <boxGeometry args={[0.07, 0.006, 0.12]} />
          </mesh>
          <mesh position={[0, 0.05, 0.16]} material={MAT.graphite}>
            <boxGeometry args={[0.05, 0.03, 0.01]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function Portal({ x, height, children }: { x: number; height: number; children?: ReactNode }) {
  return (
    <group position={[x, TOP, 0]}>
      {[-0.22, 0.22].map((dx) => (
        <mesh key={dx} position={[dx, height / 2, -0.2]} material={MAT.steel} castShadow>
          <boxGeometry args={[0.05, height, 0.05]} />
        </mesh>
      ))}
      <mesh position={[0, height, -0.2]} material={MAT.steel} castShadow>
        <boxGeometry args={[0.5, 0.05, 0.06]} />
      </mesh>
      {children}
    </group>
  );
}

function Filler({ liquid }: { liquid: string }) {
  const beam = useRef<THREE.Group>(null);
  const pumps = useRef<Array<THREE.MeshStandardMaterial | null>>([]);
  const liquidMat = useMemo(() => new THREE.MeshStandardMaterial({ color: liquid, roughness: 0.3, transparent: true, opacity: 0.9 }), [liquid]);
  useFrame(() => {
    const p = runtime.latest().plant;
    if (beam.current) beam.current.position.y = 0.38 - p.nozzleBeam * 0.2;
    p.pumpBusy.forEach((b, k) => {
      const m = pumps.current[k];
      if (m) m.emissiveIntensity = b ? 0.9 : 0;
    });
  });
  const x = stationX(G.FILL);
  return (
    <Portal x={x} height={0.55}>
      <group ref={beam} position={[0, 0.38, 0]}>
        <mesh position={[0, 0, -0.08]} material={MAT.steelDark} castShadow>
          <boxGeometry args={[0.42, 0.04, 0.2]} />
        </mesh>
        {HEAD_LIST.map((h) => (
          <group key={h} position={[slotX(G.FILL, h) - x, 0, 0]}>
            <mesh position={[0, -0.09, 0]} material={MAT.steel}>
              <cylinderGeometry args={[0.006, 0.006, 0.16, 10]} />
            </mesh>
            <mesh position={[0, 0.06, -0.06]} rotation-x={0.6} material={MAT.hose}>
              <cylinderGeometry args={[0.008, 0.008, 0.16, 8]} />
            </mesh>
          </group>
        ))}
      </group>
      {/* servo piston pumps on the back of the frame */}
      {HEAD_LIST.map((h) => (
        <mesh key={h} position={[slotX(G.FILL, h) - x, 0.12, -0.3]} rotation-z={Math.PI / 2} castShadow>
          <cylinderGeometry args={[0.025, 0.025, 0.08, 16]} />
          <meshStandardMaterial
            ref={(m) => {
              pumps.current[h - 1] = m;
            }}
            color="#6e7880"
            metalness={0.6}
            roughness={0.35}
            emissive={liquid}
            emissiveIntensity={0}
          />
        </mesh>
      ))}
      <mesh position={[0, 0.03, -0.3]} material={liquidMat}>
        <boxGeometry args={[0.36, 0.01, 0.01]} />
      </mesh>
    </Portal>
  );
}

function Tank({ liquid }: { liquid: string }) {
  const level = useRef<THREE.Mesh>(null);
  const valve = useRef<THREE.MeshStandardMaterial>(null);
  const h = 0.42;
  useFrame(() => {
    const s = runtime.latest();
    const f = Math.max(0.01, s.plant.tankPct / 100);
    if (level.current) {
      level.current.scale.y = f;
      level.current.position.y = (h * f) / 2;
    }
    if (valve.current) valve.current.emissiveIntensity = s.outputs.DO_TankInletValve ? 0.8 : 0;
  });
  return (
    <group position={[stationX(G.FILL), TOP + 0.36, BACK_Z - 0.2]}>
      {[-0.1, 0.1].map((dx) => (
        <mesh key={dx} position={[dx, -0.18, 0]} material={MAT.steelDark}>
          <cylinderGeometry args={[0.01, 0.01, 0.36, 8]} />
        </mesh>
      ))}
      <mesh position={[0, h / 2, 0]} material={MAT.guard}>
        <cylinderGeometry args={[0.13, 0.13, h, 32, 1, true]} />
      </mesh>
      <mesh ref={level}>
        <cylinderGeometry args={[0.125, 0.125, h, 32]} />
        <meshStandardMaterial color={liquid} roughness={0.3} transparent opacity={0.8} />
      </mesh>
      <mesh position={[0, h + 0.01, 0]} material={MAT.steel}>
        <cylinderGeometry args={[0.135, 0.135, 0.02, 32]} />
      </mesh>
      <mesh position={[0.16, h - 0.04, 0]}>
        <boxGeometry args={[0.05, 0.04, 0.04]} />
        <meshStandardMaterial ref={valve} color="#56606a" emissive="#2a62a8" emissiveIntensity={0} />
      </mesh>
    </group>
  );
}

function Capper() {
  const head = useRef<THREE.Group>(null);
  const spindles = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    const p = runtime.latest().plant;
    if (head.current) head.current.position.y = 0.38 - p.capper * 0.19;
    if (spindles.current && p.capSpin) for (const c of spindles.current.children) c.rotation.y += dt * 18;
  });
  const x = stationX(G.CAP);
  return (
    <Portal x={x} height={0.55}>
      <group ref={head} position={[0, 0.38, 0]}>
        <mesh position={[0, 0.03, -0.06]} material={MAT.graphite} castShadow>
          <boxGeometry args={[0.42, 0.06, 0.2]} />
        </mesh>
        <group ref={spindles}>
          {HEAD_LIST.map((h) => (
            <group key={h} position={[slotX(G.CAP, h) - x, -0.04, 0]}>
              <mesh material={MAT.steel}>
                <cylinderGeometry args={[0.012, 0.012, 0.08, 12]} />
              </mesh>
              <mesh position={[0, -0.05, 0]} material={MAT.rubber}>
                <cylinderGeometry args={[0.022, 0.018, 0.025, 6]} />
              </mesh>
            </group>
          ))}
        </group>
      </group>
    </Portal>
  );
}

function CapFeeder() {
  const fill = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const f = Math.max(0.02, runtime.latest().plant.capChute / MECHANICS.capChuteCapacity);
    if (fill.current) fill.current.scale.y = f;
  });
  const x = stationX(G.CAP) + 0.25;
  return (
    <group position={[x, TOP + 0.55, BACK_Z - 0.05]}>
      <mesh material={MAT.steel} castShadow>
        <cylinderGeometry args={[0.16, 0.1, 0.12, 32, 1, true]} />
      </mesh>
      <mesh position={[0, -0.06, 0]} material={MAT.steelDark}>
        <cylinderGeometry args={[0.1, 0.1, 0.01, 32]} />
      </mesh>
      <mesh position={[0, -0.25, 0]} material={MAT.steelDark}>
        <cylinderGeometry args={[0.02, 0.03, 0.38, 10]} />
      </mesh>
      {/* chute down to the capping head */}
      <mesh position={[-0.16, -0.08, 0.14]} rotation={[0.9, 0, 0.5]} material={MAT.steel}>
        <boxGeometry args={[0.03, 0.34, 0.02]} />
      </mesh>
      <mesh ref={fill} position={[0, -0.04, 0]} material={MAT.cap}>
        <cylinderGeometry args={[0.12, 0.09, 0.05, 24]} />
      </mesh>
    </group>
  );
}

function Vision() {
  const ring = useRef<THREE.MeshStandardMaterial>(null);
  useFrame(() => {
    const ok = runtime.latest().inputs.DI_VisionReady;
    if (ring.current) {
      ring.current.emissive.set(ok ? '#d8ecff' : '#5a1d18');
      ring.current.emissiveIntensity = ok ? 0.9 : 0.3;
    }
  });
  const x = stationX(G.VISION);
  return (
    <group position={[x, TOP, 0]}>
      <mesh position={[0, 0.25, -0.2]} material={MAT.steel}>
        <boxGeometry args={[0.04, 0.5, 0.04]} />
      </mesh>
      <mesh position={[0, 0.42, -0.1]} material={MAT.steel}>
        <boxGeometry args={[0.04, 0.04, 0.22]} />
      </mesh>
      <mesh position={[0, 0.36, 0.02]} material={MAT.graphite} castShadow>
        <boxGeometry args={[0.07, 0.1, 0.07]} />
      </mesh>
      <mesh position={[0, 0.3, 0.02]} rotation-x={Math.PI / 2} material={MAT.lens}>
        <cylinderGeometry args={[0.022, 0.022, 0.02, 20]} />
      </mesh>
      <mesh position={[0, 0.29, 0.02]} rotation-x={Math.PI / 2}>
        <torusGeometry args={[0.05, 0.008, 8, 32]} />
        <meshStandardMaterial ref={ring} color="#e8eef3" emissive="#d8ecff" emissiveIntensity={0.9} />
      </mesh>
    </group>
  );
}

function Reject() {
  const rods = useRef<Array<THREE.Group | null>>([]);
  useFrame(() => {
    const p = runtime.latest().plant;
    p.pushers.forEach((v, k) => {
      const r = rods.current[k];
      if (r) r.position.z = -0.12 + v * 0.12;
    });
  });
  const x = stationX(G.DISCHARGE);
  return (
    <group>
      {HEAD_LIST.map((h) => (
        <group key={h} position={[slotX(G.DISCHARGE, h), TOP + 0.05, 0]}>
          <mesh position={[0, 0, -0.17]} material={MAT.steelDark} castShadow>
            <boxGeometry args={[0.05, 0.04, 0.08]} />
          </mesh>
          <group
            ref={(g) => {
              rods.current[h - 1] = g;
            }}
            position={[0, 0, -0.12]}
          >
            <mesh position={[0, 0, -0.03]} rotation-x={Math.PI / 2} material={MAT.steel}>
              <cylinderGeometry args={[0.006, 0.006, 0.08, 8]} />
            </mesh>
            <mesh position={[0, 0, 0.012]} material={MAT.graphite}>
              <boxGeometry args={[0.06, 0.05, 0.01]} />
            </mesh>
          </group>
        </group>
      ))}
      {/* chute and locked reject tray on the operator side */}
      <mesh position={[x, TOP - 0.06, REJECT_Z + 0.13]} rotation-x={0.45} material={MAT.steel}>
        <boxGeometry args={[0.38, 0.008, 0.26]} />
      </mesh>
      <group position={[x, TOP - 0.32, REJECT_Z + 0.36]}>
        <mesh position={[0, 0, 0]} material={MAT.tray}>
          <boxGeometry args={[0.4, 0.008, 0.2]} />
        </mesh>
        {[-0.2, 0.2].map((dx) => (
          <mesh key={dx} position={[dx, 0.06, 0]} material={MAT.tray}>
            <boxGeometry args={[0.008, 0.12, 0.2]} />
          </mesh>
        ))}
        <mesh position={[0, 0.06, 0.1]} material={MAT.tray}>
          <boxGeometry args={[0.4, 0.12, 0.008]} />
        </mesh>
        <mesh position={[0.15, 0.1, 0.106]} material={MAT.steel}>
          <boxGeometry args={[0.04, 0.03, 0.006]} />
        </mesh>
      </group>
    </group>
  );
}

function Outfeed() {
  const table = useRef<THREE.Group>(null);
  useFrame(() => {
    const n = Math.min(24, Math.round(runtime.latest().plant.outfeedCount));
    table.current?.children.forEach((c, k) => (c.visible = k < n));
  });
  const x0 = LINE_END_X + 0.05;
  return (
    <group>
      <mesh position={[x0 + 0.45, TOP / 2, 0]} material={MAT.steel} castShadow>
        <boxGeometry args={[0.9, TOP, 0.5]} />
      </mesh>
      <mesh position={[x0 + 0.45, TOP + 0.004, 0]} material={MAT.slat}>
        <boxGeometry args={[0.9, 0.008, 0.48]} />
      </mesh>
      <mesh position={[x0 + 0.1, TOP + 0.08, -0.1]} material={MAT.graphite}>
        <boxGeometry args={[0.03, 0.05, 0.03]} />
      </mesh>
      <group ref={table}>
        {Array.from({ length: 24 }, (_, k) => (
          <group key={k} position={[x0 + 0.3 + (k % 8) * 0.07, TOP + 0.05, -0.15 + Math.floor(k / 8) * 0.075]}>
            <mesh material={MAT.bottle}>
              <cylinderGeometry args={[0.026, 0.026, 0.1, 12]} />
            </mesh>
            <mesh position={[0, 0.058, 0]} material={MAT.cap}>
              <cylinderGeometry args={[0.014, 0.014, 0.016, 10]} />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
}

function Guards({ open }: { open: boolean }) {
  const x0 = -0.22;
  const x1 = LINE_END_X + 0.02;
  const h = 0.82;
  const panels = 4;
  const w = (x1 - x0) / panels;
  return (
    <group>
      {[FRONT_Z, BACK_Z].map((z) =>
        Array.from({ length: panels + 1 }, (_, k) => (
          <mesh key={`${z}${k}`} position={[x0 + k * w, TOP + h / 2, z]} material={MAT.guardEdge} castShadow>
            <boxGeometry args={[0.025, h, 0.025]} />
          </mesh>
        )),
      )}
      {[FRONT_Z, BACK_Z].map((z) => (
        <mesh key={`top${z}`} position={[(x0 + x1) / 2, TOP + h, z]} material={MAT.guardEdge}>
          <boxGeometry args={[x1 - x0, 0.025, 0.025]} />
        </mesh>
      ))}
      {Array.from({ length: panels }, (_, k) => {
        const swung = open && k === 1;
        return (
          <group key={k} position={[x0 + k * w, TOP, FRONT_Z]} rotation-y={swung ? -1.1 : 0}>
            <mesh position={[w / 2, h / 2, 0]} material={MAT.guard}>
              <boxGeometry args={[w - 0.03, h - 0.03, 0.006]} />
            </mesh>
            <mesh position={[w - 0.06, h / 2, 0.02]} material={MAT.steel}>
              <boxGeometry args={[0.015, 0.12, 0.015]} />
            </mesh>
          </group>
        );
      })}
      {Array.from({ length: panels }, (_, k) => (
        <mesh key={`b${k}`} position={[x0 + (k + 0.5) * w, TOP + h / 2, BACK_Z]} material={MAT.guard}>
          <boxGeometry args={[w - 0.03, h - 0.03, 0.006]} />
        </mesh>
      ))}
      <mesh position={[(x0 + x1) / 2, TOP + h + 0.002, (FRONT_Z + BACK_Z) / 2]} rotation-x={-Math.PI / 2} material={MAT.guard}>
        <planeGeometry args={[x1 - x0, FRONT_Z - BACK_Z]} />
      </mesh>
    </group>
  );
}

function Beacon() {
  const red = useRef<THREE.MeshStandardMaterial>(null);
  const amber = useRef<THREE.MeshStandardMaterial>(null);
  const green = useRef<THREE.MeshStandardMaterial>(null);
  useFrame(() => {
    const s = runtime.latest();
    const o = s.outputs;
    const flash = o.DO_Buzzer ? Math.floor(s.simulationTimeMs / 400) % 2 === 0 : true;
    if (red.current) red.current.emissiveIntensity = o.DO_LampRed && flash ? 2.2 : 0.05;
    if (amber.current) amber.current.emissiveIntensity = o.DO_LampAmber ? 1.8 : 0.05;
    if (green.current) green.current.emissiveIntensity = o.DO_LampGreen ? 1.8 : 0.05;
  });
  const seg = (y: number, color: string, ref: RefObject<THREE.MeshStandardMaterial | null>) => (
    <mesh position={[0, y, 0]}>
      <cylinderGeometry args={[0.035, 0.035, 0.065, 24]} />
      <meshStandardMaterial ref={ref} color={color} emissive={color} emissiveIntensity={0.05} transparent opacity={0.92} />
    </mesh>
  );
  return (
    <group position={[LINE_END_X - 0.02, TOP + 0.84, BACK_Z]}>
      <mesh position={[0, 0.02, 0]} material={MAT.graphite}>
        <cylinderGeometry args={[0.04, 0.04, 0.03, 24]} />
      </mesh>
      {seg(0.07, '#2ecc5c', green)}
      {seg(0.14, '#ffb02e', amber)}
      {seg(0.21, '#ff3b2f', red)}
      <mesh position={[0, 0.255, 0]} material={MAT.graphite}>
        <cylinderGeometry args={[0.037, 0.037, 0.02, 24]} />
      </mesh>
    </group>
  );
}

function OperatorPanel() {
  const screen = useRef<THREE.MeshStandardMaterial>(null);
  useFrame(() => {
    const s = runtime.latest();
    if (screen.current) {
      const c = s.state === 'ABORTED' || s.state === 'ABORTING' ? '#b8382e' : s.state === 'EXECUTE' || s.state === 'COMPLETING' ? '#2f7d4a' : '#4b6a8c';
      screen.current.emissive.set(c);
    }
  });
  return (
    <group position={[-0.55, TOP + 0.32, 0.42]} rotation-y={0.5}>
      <mesh position={[0, -0.18, -0.06]} material={MAT.steel}>
        <boxGeometry args={[0.03, 0.36, 0.03]} />
      </mesh>
      <mesh material={MAT.graphite} castShadow>
        <boxGeometry args={[0.32, 0.22, 0.04]} />
      </mesh>
      <mesh position={[0, 0.01, 0.021]}>
        <planeGeometry args={[0.27, 0.16]} />
        <meshStandardMaterial ref={screen} color="#1c2329" emissive="#4b6a8c" emissiveIntensity={0.6} />
      </mesh>
    </group>
  );
}

// ------------------------------------------------------------------ bottles

function Bottles() {
  const refs = useRef<Array<THREE.Group | null>>([]);
  const liquidMats = useMemo(() => Array.from({ length: POOL }, () => new THREE.MeshStandardMaterial({ color: '#e9b98a', roughness: 0.35 })), []);
  useFrame(() => {
    const s = runtime.latest();
    const r = recipeOf(s);
    const d = bottleDims(r);
    const bs = s.plant.bottles;
    for (let k = 0; k < POOL; k++) {
      const g = refs.current[k];
      if (!g) continue;
      const b = bs[k];
      if (!b) {
        g.visible = false;
        continue;
      }
      g.visible = true;
      let y = TOP;
      let z = b.z;
      let tilt = 0;
      if (b.where === 'REJECT') {
        const t = Math.max(0, b.z - REJECT_Z) / 0.22;
        y = TOP - t * 0.3;
        z = REJECT_Z + t * 0.24;
        tilt = t * 0.4;
      }
      g.position.set(b.x, y, z);
      g.rotation.x = tilt;
      g.scale.set(d.radius / 0.03, d.height / 0.13, d.radius / 0.03);
      const [body, liquid, cap] = g.children as [THREE.Mesh, THREE.Mesh, THREE.Mesh];
      void body;
      const f = Math.min(1, b.fillMl / r.fillVolumeMl);
      liquid.visible = f > 0.01;
      liquid.scale.y = Math.max(0.01, f * 0.82);
      liquid.position.y = (0.1 * f * 0.82) / 2 + 0.004;
      (liquid.material as THREE.MeshStandardMaterial).color.set(r.liquidColor);
      cap.visible = b.capped;
      cap.rotation.z = b.capSlant ? 0.45 : 0;
    }
  });
  return (
    <group>
      {Array.from({ length: POOL }, (_, k) => (
        <group
          key={k}
          visible={false}
          ref={(g) => {
            refs.current[k] = g;
          }}
        >
          <mesh position={[0, 0.055, 0]} material={MAT.bottle} castShadow>
            <cylinderGeometry args={[0.03, 0.03, 0.11, 18]} />
          </mesh>
          <mesh material={liquidMats[k]}>
            <cylinderGeometry args={[0.027, 0.027, 0.1, 18]} />
          </mesh>
          <mesh position={[0, 0.124, 0]} material={MAT.cap}>
            <cylinderGeometry args={[0.016, 0.016, 0.022, 14]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** Shift-register overlay: a marker above every tracked slot (square = good so far, triangle = reject). */
function RegisterMarkers() {
  const refs = useRef<Array<THREE.Mesh | null>>([]);
  const good = useMemo(() => new THREE.MeshBasicMaterial({ color: '#1d7238' }), []);
  const bad = useMemo(() => new THREE.MeshBasicMaterial({ color: '#c62e24' }), []);
  const square = useMemo(() => new THREE.PlaneGeometry(0.03, 0.03), []);
  const tri = useMemo(() => new THREE.CircleGeometry(0.022, 3), []);
  useFrame(() => {
    const reg = runtime.latest().register;
    for (let g = 0; g < GROUPS; g++) {
      for (const h of HEAD_LIST) {
        const m = refs.current[g * HEADS + h - 1];
        const rec = reg[g]?.[h - 1];
        if (!m) continue;
        m.visible = Boolean(rec);
        if (rec) {
          const rej = rec.reject !== null;
          m.material = rej ? bad : good;
          m.geometry = rej ? tri : square;
        }
      }
    }
  });
  return (
    <group>
      {Array.from({ length: GROUPS }, (_, g) =>
        HEAD_LIST.map((h) => (
          <mesh
            key={`${g}-${h}`}
            position={[slotX(g, h), TOP + 0.26, 0]}
            ref={(m) => {
              refs.current[g * HEADS + h - 1] = m;
            }}
            material={good}
            geometry={square}
          />
        )),
      )}
    </group>
  );
}

const SELECT_POS: Record<ComponentId, [number, number]> = {
  infeed: [-0.6, 0],
  index: [0, 0.2],
  'tare-in': [stationX(G.TARE_IN), 0],
  filler: [stationX(G.FILL), 0],
  tank: [stationX(G.FILL), BACK_Z - 0.2],
  capper: [stationX(G.CAP), 0],
  'cap-feed': [stationX(G.CAP) + 0.25, BACK_Z - 0.05],
  'tare-out': [stationX(G.TARE_OUT), 0],
  vision: [stationX(G.VISION), 0],
  reject: [stationX(G.DISCHARGE), REJECT_Z + 0.3],
  outfeed: [LINE_END_X + 0.5, 0],
  guard: [MID, FRONT_Z],
  beacon: [LINE_END_X, BACK_Z],
  hmi: [-0.55, 0.42],
};

function SelectionMarker({ selected }: { selected: ComponentId | null }) {
  if (!selected) return null;
  const p = SELECT_POS[selected];
  return (
    <mesh position={[p[0], 0.012, p[1]]} rotation-x={-Math.PI / 2}>
      <ringGeometry args={[0.24, 0.27, 48]} />
      <meshBasicMaterial color="#1d5c9e" transparent opacity={0.85} />
    </mesh>
  );
}
