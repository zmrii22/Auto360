/**
 * Procedural 3D sorting cell (no external models). Every moving part reads
 * the latest simulation snapshot in useFrame. The scene never computes
 * controller outputs itself (FR-015).
 */
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Html, OrbitControls } from '@react-three/drei';
import { createContext, useContext, useEffect, useMemo, useRef, type ComponentRef, type ReactNode, type RefObject } from 'react';
import * as THREE from 'three';
import { LAYOUT, type SimSnapshot } from '@autoline/contracts';

type OrbitControlsImpl = ComponentRef<typeof OrbitControls>;
import { runtime } from '../runtime/runtime.ts';
import type { Prefs } from '../runtime/prefs.ts';
import type { ComponentId } from './components.ts';

export type CameraPreset = 'iso' | 'top' | 'operator' | 'maintenance';

const PRESETS: Record<CameraPreset, { pos: [number, number, number]; target: [number, number, number] }> = {
  iso: { pos: [7.4, 4.9, 6.1], target: [2.5, 0.5, -0.3] },
  top: { pos: [2.5, 9.5, 0.4], target: [2.5, 0, -0.3] },
  operator: { pos: [2.6, 1.75, 3.7], target: [2.6, 0.75, -0.4] },
  maintenance: { pos: [-2.2, 2.3, 2.6], target: [1.4, 0.7, 0] },
};

const BELT_Y = 0.78;
const PROD_H = 0.12;
const LANE_Z0 = -0.22;
const POOL = 48;

const MAT = {
  alu: new THREE.MeshStandardMaterial({ color: '#b9c0c7', metalness: 0.55, roughness: 0.38 }),
  aluDark: new THREE.MeshStandardMaterial({ color: '#8b939b', metalness: 0.5, roughness: 0.45 }),
  graphite: new THREE.MeshStandardMaterial({ color: '#2f353b', metalness: 0.3, roughness: 0.6 }),
  roller: new THREE.MeshStandardMaterial({ color: '#9aa2aa', metalness: 0.7, roughness: 0.3 }),
  cabinet: new THREE.MeshStandardMaterial({ color: '#d3d7db', metalness: 0.1, roughness: 0.7 }),
  floor: new THREE.MeshStandardMaterial({ color: '#b8bec4', roughness: 0.95 }),
  fence: new THREE.MeshStandardMaterial({ color: '#d9a21b', metalness: 0.2, roughness: 0.6 }),
  mesh: new THREE.MeshStandardMaterial({ color: '#3a4046', transparent: true, opacity: 0.16, side: THREE.DoubleSide }),
  cardboard: new THREE.MeshStandardMaterial({ color: '#b58c5c', roughness: 0.85 }),
  sensorBody: new THREE.MeshStandardMaterial({ color: '#3b4249', roughness: 0.5 }),
  chute: new THREE.MeshStandardMaterial({ color: '#9ba3ab', metalness: 0.4, roughness: 0.5, side: THREE.DoubleSide }),
  bin: new THREE.MeshStandardMaterial({ color: '#5b6f86', roughness: 0.7, side: THREE.DoubleSide }),
  binReject: new THREE.MeshStandardMaterial({ color: '#7b5a52', roughness: 0.7, side: THREE.DoubleSide }),
  rod: new THREE.MeshStandardMaterial({ color: '#e8ebee', metalness: 0.9, roughness: 0.15 }),
  plate: new THREE.MeshStandardMaterial({ color: '#2f353b', metalness: 0.4, roughness: 0.5 }),
};

const CLASS_LABEL: Record<string, string> = { A: '#2a62a8', B: '#7a4ea3', UNKNOWN: '#b58c5c', AMBIGUOUS: '#6b7178' };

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

export function CellScene(props: CellSceneProps) {
  const layer = useRef<HTMLDivElement>(null);
  return (
    <div className="scene-wrap">
    <div ref={layer} className="scene-label-layer" aria-hidden />
    <LabelLayer.Provider value={layer}>
    <Canvas
      shadows
      dpr={[1, 1.75]}
      camera={{ position: PRESETS.iso.pos, fov: 38, near: 0.05, far: 80 }}
      onPointerMissed={() => props.onSelect(null)}
      gl={{ antialias: true, preserveDrawingBuffer: true }}
      aria-label="3D view of the simulated sorting cell"
    >
      <color attach="background" args={['#c3c9cf']} />
      <fog attach="fog" args={['#c3c9cf', 14, 30]} />
      <hemisphereLight args={['#f4f6f8', '#8d949b', 1.1]} />
      <directionalLight
        position={[6, 9, 5]}
        intensity={1.6}
        castShadow
        shadow-mapSize={[1536, 1536]}
        shadow-camera-left={-6}
        shadow-camera-right={6}
        shadow-camera-top={5}
        shadow-camera-bottom={-5}
        shadow-bias={-0.0004}
      />
      <directionalLight position={[-4, 5, -6]} intensity={0.45} />
      <CameraRig preset={props.preset} nonce={props.presetNonce} reduced={props.prefs.reducedMotion} />
      <Floor />
      <Cell {...props} />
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
    if (camera.position.distanceTo(g.pos) < 0.01) goal.current = null;
  });

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      target={PRESETS.iso.target}
      enableDamping={!reduced}
      maxPolarAngle={Math.PI / 2.05}
      minDistance={1.2}
      maxDistance={18}
      onStart={() => (goal.current = null)}
    />
  );
}

function Floor() {
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} receiveShadow material={MAT.floor}>
        <planeGeometry args={[40, 40]} />
      </mesh>
      {/* hazard walkway markings */}
      <mesh rotation-x={-Math.PI / 2} position={[2.5, 0.002, 2.25]}>
        <planeGeometry args={[9.6, 0.08]} />
        <meshStandardMaterial color="#d9a21b" />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[2.5, 0.002, -2.35]}>
        <planeGeometry args={[9.6, 0.08]} />
        <meshStandardMaterial color="#d9a21b" />
      </mesh>
    </group>
  );
}

// -------------------------------------------------------------------- cell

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

function Label({ position, title, lines, show, alert }: { position: [number, number, number]; title: string; lines?: string[]; show: boolean; alert?: boolean }) {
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

function Cell(props: CellSceneProps) {
  const { prefs, snap } = props;
  const sel = (id: ComponentId) => props.onSelect(id);
  const io = prefs.showIoOverlay;
  const i = snap.inputs;
  const o = snap.outputs;
  const tf = (b: boolean) => (b ? 'TRUE' : 'FALSE');
  const P = { onSelect: sel, onHover: props.onHover };

  return (
    <group>
      <Pick id="conveyor" {...P}>
        <Conveyor />
      </Pick>
      <Label position={[0.9, 1.25, 0.45]} title="CV1 Main conveyor" show={prefs.showLabels} lines={io ? [`AO_SpeedRef ${o.AO_SpeedRef.toFixed(2)}`, `AI_ActualSpeed ${i.AI_ActualSpeed.toFixed(2)}`, `AI_EncoderPulses ${i.AI_EncoderPulses}`] : undefined} />

      <Pick id="feeder" {...P}>
        <Feeder />
      </Pick>
      <Label position={[-0.05, 1.55, 0]} title="FD1 Feeder" show={prefs.showLabels} lines={io ? [`DO_FeederEnable ${tf(o.DO_FeederEnable)}`] : undefined} />

      <Pick id="pe-entry" {...P}>
        <Photoeye x={LAYOUT.peEntryX} tag="DI_PE_Entry" />
      </Pick>
      <Label position={[LAYOUT.peEntryX, 1.22, -0.36]} title="B1 PE_IN" show={prefs.showLabels} alert={snap.activeAlarmIds.includes('ALM-006')} lines={io ? [`DI_PE_Entry ${tf(i.DI_PE_Entry)}`] : undefined} />

      <Pick id="pe-classify" {...P}>
        <Photoeye x={LAYOUT.classifyX} tag="DI_PE_Classify" classifier />
      </Pick>
      <Label
        position={[LAYOUT.classifyX, 1.42, -0.36]}
        title="B2 CLASSIFY"
        show={prefs.showLabels}
        lines={io ? [`DI_PE_Classify ${tf(i.DI_PE_Classify)}`, `ClassA ${tf(i.DI_ClassA)} · ClassB ${tf(i.DI_ClassB)}`] : undefined}
      />

      <Pick id="div-a" {...P}>
        <Diverter x={LAYOUT.diverterAX} which="A" />
      </Pick>
      <Label position={[LAYOUT.diverterAX, 1.2, 0.62]} title="Y1 DIV A" show={prefs.showLabels} alert={snap.activeAlarmIds.includes('ALM-007')} lines={io ? [`DO_DivA_Extend ${tf(o.DO_DivA_Extend)}`, `Home ${tf(i.DI_DivA_Home)} · Ext ${tf(i.DI_DivA_Extended)}`] : undefined} />

      <Pick id="div-b" {...P}>
        <Diverter x={LAYOUT.diverterBX} which="B" />
      </Pick>
      <Label position={[LAYOUT.diverterBX, 1.2, 0.62]} title="Y2 DIV B" show={prefs.showLabels} lines={io ? [`DO_DivB_Extend ${tf(o.DO_DivB_Extend)}`, `Home ${tf(i.DI_DivB_Home)} · Ext ${tf(i.DI_DivB_Extended)}`] : undefined} />

      <Lane x={LAYOUT.diverterAX} />
      <Lane x={LAYOUT.diverterBX} />
      <Pick id="pe-exit-a" {...P}>
        <LanePhotoeye x={LAYOUT.diverterAX} tag="DI_PE_ExitA" />
      </Pick>
      <Pick id="pe-exit-b" {...P}>
        <LanePhotoeye x={LAYOUT.diverterBX} tag="DI_PE_ExitB" />
      </Pick>
      <Label position={[LAYOUT.diverterAX + 0.32, 1.0, LANE_Z0 - LAYOUT.laneExitSensorAt]} title="B3 EXIT A" show={prefs.showLabels && io} lines={[`DI_PE_ExitA ${tf(i.DI_PE_ExitA)}`]} />
      <Label position={[LAYOUT.diverterBX + 0.32, 1.0, LANE_Z0 - LAYOUT.laneExitSensorAt]} title="B4 EXIT B" show={prefs.showLabels && io} lines={[`DI_PE_ExitB ${tf(i.DI_PE_ExitB)}`]} />

      <Pick id="bin-a" {...P}>
        <Bin position={[LAYOUT.diverterAX, 0, -1.42]} which="A" />
      </Pick>
      <Pick id="bin-b" {...P}>
        <Bin position={[LAYOUT.diverterBX, 0, -1.42]} which="B" />
      </Pick>
      <Label position={[LAYOUT.diverterAX, 0.85, -1.42]} title={`BIN A ${snap.plant.bins.A}/${snap.config.laneCapacityA}`} show={prefs.showLabels} alert={i.DI_LaneA_Full} />
      <Label position={[LAYOUT.diverterBX, 0.85, -1.42]} title={`BIN B ${snap.plant.bins.B}/${snap.config.laneCapacityB}`} show={prefs.showLabels} alert={i.DI_LaneB_Full} />

      <Pick id="pe-reject" {...P}>
        <Photoeye x={LAYOUT.peRejectX} tag="DI_PE_Reject" />
      </Pick>
      <Label position={[LAYOUT.peRejectX, 1.22, -0.36]} title="B5 REJECT" show={prefs.showLabels} lines={io ? [`DI_PE_Reject ${tf(i.DI_PE_Reject)}`] : undefined} />
      <Pick id="bin-reject" {...P}>
        <RejectChute />
      </Pick>
      <Label position={[5.75, 0.95, 0]} title={`REJECT ${snap.plant.bins.REJECT}`} show={prefs.showLabels} />

      <Pick id="vfd" {...P}>
        <DriveCabinet />
      </Pick>
      <Label position={[-1.05, 2.0, 1.15]} title="U1 VFD" show={prefs.showLabels} alert={snap.activeAlarmIds.includes('ALM-003')} lines={io ? [`Ready ${tf(i.DI_DriveReady)} · Fault ${tf(i.DI_DriveFault)}`] : undefined} />

      <Pick id="air" {...P}>
        <AirUnit />
      </Pick>
      <Label position={[3.25, 1.05, 1.05]} title="PN1 AIR" show={prefs.showLabels} alert={!i.DI_AirHealthy} lines={io ? [`DI_AirHealthy ${tf(i.DI_AirHealthy)}`] : undefined} />

      <Pick id="guard" {...P}>
        <Fence />
      </Pick>
      <Label position={[1.45, 1.75, 1.75]} title="S1 GUARD" show={prefs.showLabels} alert={!i.DI_GuardHealthy} lines={io ? [`DI_GuardHealthy ${tf(i.DI_GuardHealthy)}`] : undefined} />

      <Pick id="beacon" {...P}>
        <Beacon />
      </Pick>

      <Pick id="hmi" {...P}>
        <OperatorStation />
      </Pick>
      <Label position={[3.0, 1.95, 2.0]} title="A1 OPERATOR" show={prefs.showLabels} alert={!i.DI_EStopHealthy} lines={io ? [`DI_EStopHealthy ${tf(i.DI_EStopHealthy)}`] : undefined} />

      <Products showBounds={prefs.showBounds} />
      {prefs.showBeams ? <Beams /> : null}
      {prefs.showTracking ? <TrackingGhosts /> : null}
      <SelectionMarker selected={props.selected} />
    </group>
  );
}

// ----------------------------------------------------------------- parts

function beltTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 32;
  const g = c.getContext('2d')!;
  g.fillStyle = '#2b3035';
  g.fillRect(0, 0, 128, 32);
  g.fillStyle = '#3a4147';
  for (let x = 0; x < 128; x += 16) g.fillRect(x, 0, 3, 32);
  g.fillStyle = '#262a2e';
  for (let x = 8; x < 128; x += 16) g.fillRect(x, 0, 1, 32);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(LAYOUT.conveyorEnd / 0.5, 1);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function Conveyor() {
  const tex = useMemo(() => beltTexture(), []);
  const belt = useRef<THREE.MeshStandardMaterial>(null);
  const rollers = useRef<THREE.Group>(null);
  const lastEnc = useRef(0);
  useFrame(() => {
    const s = runtime.latest();
    const enc = s.plant.encoderM;
    if (belt.current?.map) belt.current.map.offset.x = -(enc / 0.5);
    if (rollers.current) {
      const d = enc - lastEnc.current;
      for (const r of rollers.current.children) r.rotation.z -= d / 0.04;
    }
    lastEnc.current = enc;
  });
  const len = LAYOUT.conveyorEnd;
  const legs: number[] = [0.2, 1.4, 2.6, 3.8, 4.8];
  return (
    <group>
      {/* belt top */}
      <mesh position={[len / 2, BELT_Y - 0.01, 0]} receiveShadow>
        <boxGeometry args={[len, 0.02, LAYOUT.beltWidth]} />
        <meshStandardMaterial ref={belt} map={tex} roughness={0.9} />
      </mesh>
      {/* side frames */}
      {[1, -1].map((s) => (
        <mesh key={s} position={[len / 2, BELT_Y - 0.03, s * (LAYOUT.beltWidth / 2 + 0.025)]} castShadow receiveShadow material={MAT.alu}>
          <boxGeometry args={[len + 0.12, 0.11, 0.05]} />
        </mesh>
      ))}
      {/* end drums */}
      <group ref={rollers}>
        {[0, len].map((x) => (
          <mesh key={x} position={[x, BELT_Y - 0.045, 0]} rotation-x={Math.PI / 2} material={MAT.roller}>
            <cylinderGeometry args={[0.04, 0.04, LAYOUT.beltWidth, 20]} />
          </mesh>
        ))}
      </group>
      {/* legs */}
      {legs.map((x) =>
        [1, -1].map((s) => (
          <mesh key={`${x}${s}`} position={[x, (BELT_Y - 0.08) / 2, s * 0.24]} castShadow material={MAT.aluDark}>
            <boxGeometry args={[0.045, BELT_Y - 0.08, 0.045]} />
          </mesh>
        )),
      )}
      {legs.map((x) => (
        <mesh key={`x${x}`} position={[x, 0.22, 0]} material={MAT.aluDark}>
          <boxGeometry args={[0.04, 0.04, 0.48]} />
        </mesh>
      ))}
      {/* gear motor at discharge end */}
      <mesh position={[len - 0.05, BELT_Y - 0.06, 0.36]} rotation-x={Math.PI / 2} castShadow material={MAT.graphite}>
        <cylinderGeometry args={[0.075, 0.075, 0.26, 24]} />
      </mesh>
      <mesh position={[len - 0.05, BELT_Y - 0.06, 0.25]} castShadow material={MAT.aluDark}>
        <boxGeometry args={[0.16, 0.16, 0.08]} />
      </mesh>
    </group>
  );
}

function Feeder() {
  const pusher = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const s = runtime.latest();
    if (!pusher.current) return;
    const enabled = s.outputs.DO_FeederEnable;
    const phase = (s.simulationTimeMs % s.config.feedIntervalMs) / s.config.feedIntervalMs;
    pusher.current.position.y = enabled ? 1.32 - Math.max(0, 1 - phase * 6) * 0.1 : 1.32;
  });
  return (
    <group position={[0.02, 0, 0]}>
      {/* magazine */}
      <mesh position={[0, 1.05, 0]} castShadow>
        <boxGeometry args={[0.3, 0.4, 0.3]} />
        <meshStandardMaterial color="#c4cad0" transparent opacity={0.45} metalness={0.2} roughness={0.2} />
      </mesh>
      {[-0.15, 0.15].map((x) =>
        [-0.15, 0.15].map((z) => (
          <mesh key={`${x}${z}`} position={[x, 0.98, z]} material={MAT.aluDark}>
            <boxGeometry args={[0.025, 0.55, 0.025]} />
          </mesh>
        )),
      )}
      <mesh ref={pusher} position={[0, 1.32, 0]} material={MAT.graphite}>
        <boxGeometry args={[0.24, 0.04, 0.24]} />
      </mesh>
      <mesh position={[0, 1.42, 0]} material={MAT.rod}>
        <cylinderGeometry args={[0.012, 0.012, 0.2, 10]} />
      </mesh>
    </group>
  );
}

function SensorLed({ position, tag }: { position: [number, number, number]; tag: keyof SimSnapshot['inputs'] }) {
  const mat = useRef<THREE.MeshStandardMaterial>(null);
  useFrame(() => {
    const on = Boolean(runtime.latest().inputs[tag]);
    if (mat.current) {
      mat.current.emissiveIntensity = on ? 2.4 : 0.15;
      mat.current.color.set(on ? '#ffb02e' : '#5d4a26');
    }
  });
  return (
    <mesh position={position}>
      <sphereGeometry args={[0.016, 12, 12]} />
      <meshStandardMaterial ref={mat} color="#5d4a26" emissive="#ff9d00" emissiveIntensity={0.15} />
    </mesh>
  );
}

function Photoeye({ x, tag, classifier }: { x: number; tag: keyof SimSnapshot['inputs']; classifier?: boolean }) {
  const zs = [LAYOUT.beltWidth / 2 + 0.09, -(LAYOUT.beltWidth / 2 + 0.09)];
  return (
    <group>
      {zs.map((z) => (
        <group key={z} position={[x, 0, z]}>
          <mesh position={[0, BELT_Y + 0.1, 0]} material={MAT.aluDark}>
            <boxGeometry args={[0.03, 0.26, 0.03]} />
          </mesh>
          <mesh position={[0, BELT_Y + 0.07, z > 0 ? -0.02 : 0.02]} material={MAT.sensorBody} castShadow>
            <boxGeometry args={[0.05, 0.07, 0.04]} />
          </mesh>
        </group>
      ))}
      <SensorLed position={[x + 0.03, BELT_Y + 0.1, -(LAYOUT.beltWidth / 2 + 0.07)]} tag={tag} />
      {classifier ? (
        <group position={[x, BELT_Y + 0.42, 0]}>
          {/* vision head on a gantry */}
          <mesh material={MAT.aluDark} position={[0, 0.08, 0]}>
            <boxGeometry args={[0.04, 0.04, 0.62]} />
          </mesh>
          {[0.3, -0.3].map((z) => (
            <mesh key={z} material={MAT.aluDark} position={[0, -0.12, z]}>
              <boxGeometry args={[0.04, 0.44, 0.04]} />
            </mesh>
          ))}
          <mesh material={MAT.graphite} position={[0, 0.0, 0]} castShadow>
            <boxGeometry args={[0.12, 0.1, 0.12]} />
          </mesh>
          <mesh position={[0, -0.06, 0]} rotation-x={Math.PI / 2}>
            <cylinderGeometry args={[0.03, 0.03, 0.02, 16]} />
            <meshStandardMaterial color="#14181c" metalness={0.9} roughness={0.1} />
          </mesh>
        </group>
      ) : null}
    </group>
  );
}

function LanePhotoeye({ x, tag }: { x: number; tag: keyof SimSnapshot['inputs'] }) {
  const z = LANE_Z0 - LAYOUT.laneExitSensorAt;
  const y = BELT_Y - 0.02 - LAYOUT.laneExitSensorAt * 0.16;
  return (
    <group>
      {[0.24, -0.24].map((dx) => (
        <mesh key={dx} position={[x + dx, y + 0.05, z]} material={MAT.sensorBody}>
          <boxGeometry args={[0.04, 0.08, 0.04]} />
        </mesh>
      ))}
      <SensorLed position={[x + 0.27, y + 0.07, z]} tag={tag} />
    </group>
  );
}

function Diverter({ x, which }: { x: number; which: 'A' | 'B' }) {
  const plate = useRef<THREE.Group>(null);
  const rod = useRef<THREE.Mesh>(null);
  const valve = useRef<THREE.MeshStandardMaterial>(null);
  useFrame(() => {
    const s = runtime.latest();
    const cyl = which === 'A' ? s.plant.cylA : s.plant.cylB;
    const cmd = which === 'A' ? s.outputs.DO_DivA_Extend : s.outputs.DO_DivB_Extend;
    const travel = 0.46;
    const zp = LAYOUT.beltWidth / 2 + 0.04 - cyl * travel;
    if (plate.current) plate.current.position.z = zp;
    if (rod.current) {
      const start = 0.5;
      const len = start - zp;
      rod.current.scale.y = len;
      rod.current.position.z = zp + len / 2;
    }
    if (valve.current) valve.current.emissiveIntensity = cmd ? 1.6 : 0;
  });
  return (
    <group position={[x, 0, 0]}>
      {/* cylinder body on the +z side */}
      <mesh position={[0, BELT_Y + 0.06, 0.66]} rotation-x={Math.PI / 2} castShadow material={MAT.alu}>
        <cylinderGeometry args={[0.045, 0.045, 0.34, 20]} />
      </mesh>
      <mesh position={[0, BELT_Y + 0.06, 0.5]} material={MAT.aluDark}>
        <boxGeometry args={[0.11, 0.11, 0.04]} />
      </mesh>
      <mesh position={[0, BELT_Y - 0.25, 0.66]} material={MAT.aluDark}>
        <boxGeometry args={[0.06, 0.5, 0.06]} />
      </mesh>
      {/* solenoid valve indicator */}
      <mesh position={[0.07, BELT_Y + 0.11, 0.74]}>
        <boxGeometry args={[0.04, 0.03, 0.06]} />
        <meshStandardMaterial ref={valve} color="#2b3035" emissive="#ffb02e" emissiveIntensity={0} />
      </mesh>
      <mesh ref={rod} position={[0, BELT_Y + 0.06, 0.4]} rotation-x={Math.PI / 2} material={MAT.rod}>
        <cylinderGeometry args={[0.012, 0.012, 1, 10]} />
      </mesh>
      <group ref={plate} position={[0, 0, LAYOUT.beltWidth / 2 + 0.04]}>
        <mesh position={[0, BELT_Y + 0.07, 0]} castShadow material={MAT.plate}>
          <boxGeometry args={[0.34, 0.11, 0.02]} />
        </mesh>
      </group>
    </group>
  );
}

function Lane({ x }: { x: number }) {
  const len = LAYOUT.laneLength + 0.3;
  const slope = Math.atan2(0.16, 1);
  return (
    <group position={[x, BELT_Y - 0.03, LANE_Z0]}>
      <group rotation-x={-slope}>
        <mesh position={[0, -0.02, -len / 2]} receiveShadow material={MAT.chute}>
          <boxGeometry args={[0.34, 0.015, len]} />
        </mesh>
        {Array.from({ length: 9 }, (_, k) => (
          <mesh key={k} position={[0, 0.0, -0.06 - k * 0.12]} rotation-z={Math.PI / 2} material={MAT.roller}>
            <cylinderGeometry args={[0.016, 0.016, 0.32, 10]} />
          </mesh>
        ))}
        {[0.18, -0.18].map((dx) => (
          <mesh key={dx} position={[dx, 0.03, -len / 2]} material={MAT.alu}>
            <boxGeometry args={[0.02, 0.07, len]} />
          </mesh>
        ))}
      </group>
      {[-0.4, -0.95].map((z) =>
        [0.17, -0.17].map((dx) => (
          <mesh key={`${z}${dx}`} position={[dx, -(BELT_Y - 0.1) / 2 - 0.06 + z * 0.16, z]} material={MAT.aluDark}>
            <boxGeometry args={[0.03, BELT_Y - 0.2 + z * 0.3, 0.03]} />
          </mesh>
        )),
      )}
    </group>
  );
}

function Bin({ position, which }: { position: [number, number, number]; which: 'A' | 'B' }) {
  const fill = useRef<THREE.Mesh>(null);
  const mat = useRef<THREE.MeshStandardMaterial>(null);
  useFrame(() => {
    const s = runtime.latest();
    const n = s.plant.bins[which];
    const cap = which === 'A' ? s.config.laneCapacityA : s.config.laneCapacityB;
    const f = Math.min(1, n / Math.max(1, cap));
    if (fill.current) {
      fill.current.visible = n > 0;
      fill.current.scale.y = Math.max(0.02, f);
      fill.current.position.y = 0.04 + (f * 0.36) / 2;
    }
    if (mat.current) mat.current.color.set(f >= 1 ? '#c86a52' : '#b58c5c');
  });
  return (
    <group position={position}>
      <BinShell material={MAT.bin} />
      <mesh ref={fill} position={[0, 0.1, 0]}>
        <boxGeometry args={[0.44, 0.36, 0.38]} />
        <meshStandardMaterial ref={mat} color="#b58c5c" roughness={0.9} />
      </mesh>
    </group>
  );
}

function BinShell({ material }: { material: THREE.Material }) {
  const w = 0.5;
  const d = 0.44;
  const h = 0.44;
  return (
    <group>
      <mesh position={[0, 0.02, 0]} material={material} receiveShadow>
        <boxGeometry args={[w, 0.04, d]} />
      </mesh>
      <mesh position={[0, h / 2, d / 2]} material={material} castShadow>
        <boxGeometry args={[w, h, 0.02]} />
      </mesh>
      <mesh position={[0, h / 2, -d / 2]} material={material} castShadow>
        <boxGeometry args={[w, h, 0.02]} />
      </mesh>
      <mesh position={[w / 2, h / 2, 0]} material={material} castShadow>
        <boxGeometry args={[0.02, h, d]} />
      </mesh>
      <mesh position={[-w / 2, h / 2, 0]} material={material} castShadow>
        <boxGeometry args={[0.02, h, d]} />
      </mesh>
    </group>
  );
}

function RejectChute() {
  const fill = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const n = runtime.latest().plant.bins.REJECT;
    const f = Math.min(1, n / 40);
    if (fill.current) {
      fill.current.visible = n > 0;
      fill.current.scale.y = Math.max(0.02, f);
      fill.current.position.y = 0.04 + (f * 0.36) / 2;
    }
  });
  return (
    <group>
      <mesh position={[5.22, BELT_Y - 0.2, 0]} rotation-z={-0.75} material={MAT.chute}>
        <boxGeometry args={[0.6, 0.015, 0.42]} />
      </mesh>
      {[0.22, -0.22].map((z) => (
        <mesh key={z} position={[5.22, BELT_Y - 0.16, z]} rotation-z={-0.75} material={MAT.alu}>
          <boxGeometry args={[0.6, 0.08, 0.015]} />
        </mesh>
      ))}
      <group position={[5.72, 0, 0]}>
        <BinShell material={MAT.binReject} />
        <mesh ref={fill} position={[0, 0.1, 0]}>
          <boxGeometry args={[0.44, 0.36, 0.38]} />
          <meshStandardMaterial color="#8b7a66" roughness={0.9} />
        </mesh>
      </group>
    </group>
  );
}

function DriveCabinet() {
  const disp = useRef<THREE.MeshStandardMaterial>(null);
  useFrame(() => {
    const s = runtime.latest();
    if (!disp.current) return;
    const fault = s.inputs.DI_DriveFault;
    const ready = s.inputs.DI_DriveReady;
    disp.current.emissive.set(fault ? '#ff3b2f' : ready ? '#3ddc6e' : '#ffb02e');
    disp.current.emissiveIntensity = 0.6 + Math.min(1, s.inputs.AI_ActualSpeed) * 1.2;
  });
  return (
    <group position={[-1.05, 0, 1.15]}>
      <mesh position={[0, 0.85, 0]} castShadow receiveShadow material={MAT.cabinet}>
        <boxGeometry args={[0.7, 1.7, 0.42]} />
      </mesh>
      <mesh position={[0, 0.85, 0.215]} material={MAT.aluDark}>
        <boxGeometry args={[0.66, 1.64, 0.01]} />
      </mesh>
      <mesh position={[0.12, 1.25, 0.222]}>
        <boxGeometry args={[0.16, 0.1, 0.01]} />
        <meshStandardMaterial ref={disp} color="#0d1012" emissive="#3ddc6e" emissiveIntensity={0.6} />
      </mesh>
      <mesh position={[-0.22, 0.85, 0.235]} material={MAT.graphite}>
        <boxGeometry args={[0.03, 0.18, 0.03]} />
      </mesh>
      {/* cable tray to motor */}
      <mesh position={[2.0, 0.06, 0.15]} material={MAT.aluDark}>
        <boxGeometry args={[6.1, 0.05, 0.12]} />
      </mesh>
    </group>
  );
}

function AirUnit() {
  const gauge = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const ok = runtime.latest().inputs.DI_AirHealthy;
    if (gauge.current) gauge.current.rotation.z = ok ? -0.6 : 1.2;
  });
  return (
    <group position={[3.25, 0, 1.05]}>
      <mesh position={[0, 0.45, 0]} material={MAT.aluDark}>
        <boxGeometry args={[0.05, 0.9, 0.05]} />
      </mesh>
      <mesh position={[0, 0.72, 0.05]} castShadow material={MAT.cabinet}>
        <boxGeometry args={[0.46, 0.18, 0.1]} />
      </mesh>
      {[-0.15, -0.05, 0.05, 0.15].map((x) => (
        <mesh key={x} position={[x, 0.8, 0.12]} material={MAT.graphite}>
          <boxGeometry args={[0.07, 0.05, 0.05]} />
        </mesh>
      ))}
      <mesh position={[-0.32, 0.72, 0.08]} rotation-x={Math.PI / 2}>
        <cylinderGeometry args={[0.06, 0.06, 0.03, 24]} />
        <meshStandardMaterial color="#f2f3f4" />
      </mesh>
      <mesh ref={gauge} position={[-0.32, 0.72, 0.1]}>
        <boxGeometry args={[0.008, 0.05, 0.004]} />
        <meshStandardMaterial color="#c62e24" />
      </mesh>
    </group>
  );
}

function Fence() {
  const gate = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    const open = !runtime.latest().inputs.DI_GuardHealthy;
    if (!gate.current) return;
    const target = open ? -1.25 : 0;
    gate.current.rotation.y += (target - gate.current.rotation.y) * Math.min(1, dt * 5);
  });
  const H = 1.45;
  const x0 = -0.55;
  const x1 = 6.35;
  const z0 = -1.95;
  const z1 = 1.62;
  const panel = (key: string, pos: [number, number, number], len: number, rotY: number) => (
    <group key={key} position={pos} rotation-y={rotY}>
      <mesh position={[0, H / 2, 0]} material={MAT.mesh}>
        <planeGeometry args={[len, H - 0.15]} />
      </mesh>
      <mesh position={[0, H - 0.04, 0]} material={MAT.fence}>
        <boxGeometry args={[len, 0.04, 0.03]} />
      </mesh>
      <mesh position={[0, 0.1, 0]} material={MAT.fence}>
        <boxGeometry args={[len, 0.04, 0.03]} />
      </mesh>
      {[-len / 2, len / 2].map((x) => (
        <mesh key={x} position={[x, H / 2, 0]} material={MAT.fence} castShadow>
          <boxGeometry args={[0.04, H, 0.04]} />
        </mesh>
      ))}
    </group>
  );
  const gx = 1.0;
  const gw = 0.9;
  return (
    <group>
      {panel('back', [(x0 + x1) / 2, 0, z0], x1 - x0, 0)}
      {panel('left', [x0, 0, (z0 + z1) / 2], z1 - z0, Math.PI / 2)}
      {panel('right', [x1, 0, (z0 + z1) / 2], z1 - z0, Math.PI / 2)}
      {panel('front-l', [(x0 + gx) / 2, 0, z1], gx - x0, 0)}
      {panel('front-r', [(gx + gw + x1) / 2, 0, z1], x1 - gx - gw, 0)}
      <group ref={gate} position={[gx, 0, z1]}>
        {panel('gate', [gw / 2, 0, 0], gw - 0.02, 0)}
        <mesh position={[gw - 0.08, 0.95, 0.04]} material={MAT.graphite}>
          <boxGeometry args={[0.05, 0.12, 0.04]} />
        </mesh>
      </group>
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
  const seg = (y: number, color: string, ref: React.RefObject<THREE.MeshStandardMaterial | null>) => (
    <mesh position={[0, y, 0]}>
      <cylinderGeometry args={[0.055, 0.055, 0.1, 24]} />
      <meshStandardMaterial ref={ref} color={color} emissive={color} emissiveIntensity={0.05} transparent opacity={0.92} />
    </mesh>
  );
  return (
    <group position={[5.25, BELT_Y, 0.5]}>
      <mesh position={[0, 0.2, 0]} material={MAT.aluDark}>
        <cylinderGeometry args={[0.018, 0.018, 0.4, 10]} />
      </mesh>
      <mesh position={[0, 0.42, 0]} material={MAT.graphite}>
        <cylinderGeometry args={[0.06, 0.06, 0.04, 24]} />
      </mesh>
      {seg(0.49, '#2ecc5c', green)}
      {seg(0.6, '#ffb02e', amber)}
      {seg(0.71, '#ff3b2f', red)}
      <mesh position={[0, 0.78, 0]} material={MAT.graphite}>
        <cylinderGeometry args={[0.058, 0.058, 0.03, 24]} />
      </mesh>
    </group>
  );
}

function OperatorStation() {
  const screen = useRef<THREE.MeshStandardMaterial>(null);
  const estop = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const s = runtime.latest();
    if (screen.current) {
      const c = s.machineState === 'FAULT' ? '#b8382e' : s.machineState === 'RUNNING' ? '#2f7d4a' : '#4b6a8c';
      screen.current.emissive.set(c);
    }
    if (estop.current) estop.current.position.y = s.inputs.DI_EStopHealthy ? 1.34 : 1.31;
  });
  return (
    <group position={[3.0, 0, 2.05]} rotation-y={Math.PI}>
      <mesh position={[0, 0.6, 0]} material={MAT.aluDark} castShadow>
        <boxGeometry args={[0.08, 1.2, 0.08]} />
      </mesh>
      <mesh position={[0, 1.25, 0]} rotation-x={-0.35} castShadow material={MAT.cabinet}>
        <boxGeometry args={[0.6, 0.42, 0.08]} />
      </mesh>
      <mesh position={[-0.06, 1.265, -0.04]} rotation-x={-0.35}>
        <planeGeometry args={[0.4, 0.3]} />
        <meshStandardMaterial ref={screen} color="#101418" emissive="#4b6a8c" emissiveIntensity={0.5} side={THREE.DoubleSide} />
      </mesh>
      <mesh ref={estop} position={[0.22, 1.34, -0.07]} rotation-x={Math.PI / 2 - 0.35}>
        <cylinderGeometry args={[0.04, 0.03, 0.04, 20]} />
        <meshStandardMaterial color="#c62e24" />
      </mesh>
      <mesh position={[0.22, 1.32, -0.05]} rotation-x={Math.PI / 2 - 0.35}>
        <cylinderGeometry args={[0.055, 0.055, 0.01, 20]} />
        <meshStandardMaterial color="#f2c21b" />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------- products

function productTransform(p: SimSnapshot['plant']['products'][number], out: THREE.Object3D): void {
  const L = LAYOUT.productLength;
  if (p.lane === 'MAIN') {
    out.position.set(p.x - L / 2, BELT_Y + PROD_H / 2, 0);
    out.rotation.set(0, 0, 0);
  } else if (p.lane === 'A' || p.lane === 'B') {
    const x = p.x - L / 2;
    if (p.push < 1) {
      out.position.set(x, BELT_Y + PROD_H / 2, LANE_Z0 * p.push);
      out.rotation.set(0, 0, 0);
    } else {
      const s = p.laneS;
      out.position.set(x, BELT_Y - 0.01 + PROD_H / 2 - s * 0.16, LANE_Z0 - 0.06 - s);
      out.rotation.set(-0.16, 0, 0);
    }
  } else {
    const s = p.laneS;
    out.position.set(LAYOUT.conveyorEnd + 0.05 + s * 0.8, BELT_Y + PROD_H / 2 - s * 1.4, 0);
    out.rotation.set(0, 0, -Math.min(0.75, s * 3));
  }
}

function Products({ showBounds }: { showBounds: boolean }) {
  const groups = useRef<Array<THREE.Group | null>>([]);
  const labels = useRef<Array<THREE.MeshStandardMaterial | null>>([]);
  const bodies = useRef<Array<THREE.MeshStandardMaterial | null>>([]);
  const bounds = useRef<Array<THREE.LineSegments | null>>([]);
  const boxGeo = useMemo(() => new THREE.BoxGeometry(LAYOUT.productLength, PROD_H, LAYOUT.productWidth), []);
  const edgeGeo = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(LAYOUT.productLength + 0.01, PROD_H + 0.01, LAYOUT.productWidth + 0.01)), []);

  useFrame(() => {
    const prods = runtime.latest().plant.products;
    for (let k = 0; k < POOL; k++) {
      const g = groups.current[k];
      if (!g) continue;
      const p = prods[k];
      if (!p) {
        g.visible = false;
        continue;
      }
      g.visible = true;
      productTransform(p, g);
      labels.current[k]?.color.set(CLASS_LABEL[p.cls] ?? '#b58c5c');
      bodies.current[k]?.color.set(p.status === 'WEDGED' ? '#c8704f' : '#b58c5c');
      const b = bounds.current[k];
      if (b) b.visible = showBounds;
    }
  });

  return (
    <group>
      {Array.from({ length: POOL }, (_, k) => (
        <group key={k} ref={(el) => void (groups.current[k] = el)} visible={false}>
          <mesh geometry={boxGeo} castShadow>
            <meshStandardMaterial ref={(el) => void (bodies.current[k] = el)} color="#b58c5c" roughness={0.85} />
          </mesh>
          <mesh position={[0, PROD_H / 2 + 0.001, 0]} rotation-x={-Math.PI / 2}>
            <planeGeometry args={[LAYOUT.productLength * 0.6, LAYOUT.productWidth * 0.55]} />
            <meshStandardMaterial ref={(el) => void (labels.current[k] = el)} color="#2a62a8" roughness={0.6} />
          </mesh>
          <lineSegments ref={(el) => void (bounds.current[k] = el)} geometry={edgeGeo} visible={false}>
            <lineBasicMaterial color="#ff3b2f" />
          </lineSegments>
        </group>
      ))}
    </group>
  );
}

function Beams() {
  const ids: Array<{ x: number; tag: keyof SimSnapshot['inputs'] }> = [
    { x: LAYOUT.peEntryX, tag: 'DI_PE_Entry' },
    { x: LAYOUT.classifyX, tag: 'DI_PE_Classify' },
    { x: LAYOUT.peRejectX, tag: 'DI_PE_Reject' },
  ];
  const mats = useRef<Array<THREE.MeshBasicMaterial | null>>([]);
  useFrame(() => {
    const inp = runtime.latest().inputs;
    ids.forEach((b, k) => {
      const m = mats.current[k];
      if (m) {
        const on = Boolean(inp[b.tag]);
        m.opacity = on ? 0.95 : 0.35;
        m.color.set(on ? '#ffb02e' : '#ff4d3d');
      }
    });
  });
  return (
    <group>
      {ids.map((b, k) => (
        <mesh key={b.tag} position={[b.x, BELT_Y + 0.07, 0]} rotation-x={Math.PI / 2}>
          <cylinderGeometry args={[0.004, 0.004, LAYOUT.beltWidth + 0.14, 6]} />
          <meshBasicMaterial ref={(el) => void (mats.current[k] = el)} color="#ff4d3d" transparent opacity={0.35} />
        </mesh>
      ))}
    </group>
  );
}

/** Controller's belief: tracking slots drawn at their encoder-derived positions. */
function TrackingGhosts() {
  const refs = useRef<Array<THREE.Mesh | null>>([]);
  const mats = useRef<Array<THREE.MeshBasicMaterial | null>>([]);
  const geo = useMemo(() => new THREE.BoxGeometry(LAYOUT.productLength, PROD_H * 1.6, LAYOUT.productWidth * 1.5), []);
  useFrame(() => {
    const slots = runtime.latest().tracking.filter((s) => s.phase === 'MAIN');
    for (let k = 0; k < 24; k++) {
      const m = refs.current[k];
      if (!m) continue;
      const s = slots[k];
      if (!s) {
        m.visible = false;
        continue;
      }
      m.visible = true;
      m.position.set(s.positionM - LAYOUT.productLength / 2, BELT_Y + PROD_H * 0.8, 0);
      const c = s.destination === 'A' ? '#2a62a8' : s.destination === 'B' ? '#7a4ea3' : s.destination === 'REJECT' ? '#c62e24' : '#14181c';
      mats.current[k]?.color.set(c);
    }
  });
  return (
    <group>
      {Array.from({ length: 24 }, (_, k) => (
        <mesh key={k} ref={(el) => void (refs.current[k] = el)} geometry={geo} visible={false}>
          <meshBasicMaterial ref={(el) => void (mats.current[k] = el)} wireframe color="#14181c" />
        </mesh>
      ))}
    </group>
  );
}

const SELECT_POS: Record<ComponentId, [number, number, number]> = {
  conveyor: [2.5, BELT_Y + 0.02, 0],
  feeder: [0.02, 1.0, 0],
  'pe-entry': [LAYOUT.peEntryX, BELT_Y + 0.1, 0],
  'pe-classify': [LAYOUT.classifyX, BELT_Y + 0.2, 0],
  'div-a': [LAYOUT.diverterAX, BELT_Y + 0.1, 0.5],
  'div-b': [LAYOUT.diverterBX, BELT_Y + 0.1, 0.5],
  'pe-exit-a': [LAYOUT.diverterAX, BELT_Y - 0.08, LANE_Z0 - LAYOUT.laneExitSensorAt],
  'pe-exit-b': [LAYOUT.diverterBX, BELT_Y - 0.08, LANE_Z0 - LAYOUT.laneExitSensorAt],
  'pe-reject': [LAYOUT.peRejectX, BELT_Y + 0.1, 0],
  'bin-a': [LAYOUT.diverterAX, 0.25, -1.42],
  'bin-b': [LAYOUT.diverterBX, 0.25, -1.42],
  'bin-reject': [5.72, 0.25, 0],
  vfd: [-1.05, 0.9, 1.15],
  air: [3.25, 0.7, 1.05],
  guard: [1.45, 0.75, 1.62],
  beacon: [5.25, BELT_Y + 0.55, 0.5],
  hmi: [3.0, 1.2, 2.05],
};

function SelectionMarker({ selected }: { selected: ComponentId | null }) {
  if (!selected) return null;
  const p = SELECT_POS[selected];
  return (
    <mesh position={[p[0], 0.012, p[2]]} rotation-x={-Math.PI / 2}>
      <ringGeometry args={[0.36, 0.4, 48]} />
      <meshBasicMaterial color="#1d5c9e" transparent opacity={0.85} />
    </mesh>
  );
}
