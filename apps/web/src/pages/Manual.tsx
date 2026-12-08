import { TriangleAlert } from 'lucide-react';
import { CONTROL_PARAMS, type SimSnapshot } from '@autoline/contracts';
import { runtime } from '../runtime/runtime.ts';
import { useUi } from '../runtime/hooks.ts';
import { ModePanel } from '../hmi/panels.tsx';
import { Bool, Btn, Field, Fields, ModeMark, Plate, StateMark, fmtTime } from '../ui/kit.tsx';

function jogBlocker(s: SimSnapshot): string | null {
  if (s.mode !== 'MANUAL') return 'select MANUAL mode first';
  if (s.machineState !== 'IDLE') return `machine is ${s.machineState}`;
  if (!s.inputs.DI_EStopHealthy) return 'E-stop not healthy';
  if (!s.inputs.DI_GuardHealthy) return 'guard not closed';
  if (!s.inputs.DI_AirHealthy) return 'air pressure low';
  return null;
}

export function Manual() {
  const { snap: s, events } = useUi();
  const blocker = jogBlocker(s);
  const log = events.filter((e) => (e.kind === 'COMMAND' && /JOG|SET_AUTO|SET_MANUAL/.test(e.message)) || e.kind === 'MODE' || (e.kind === 'REJECTED' && /JOG|jog|mode/.test(e.message))).slice(-40).reverse();
  const conveyorBlocker = blocker ?? (!s.inputs.DI_DriveReady ? 'drive not ready' : null);
  return (
    <div className="page">
      <div className="page-head">
        <h1>Manual simulation</h1>
        <ModeMark mode={s.mode} />
        <StateMark state={s.machineState} />
        <span className="spacer" />
        <ModePanel s={s} />
      </div>
      <div className="note warn" role="note" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginBottom: 12 }}>
        <TriangleAlert size={16} aria-hidden style={{ flex: 'none', marginTop: 1 }} />
        <span>
          <b>Maintenance mode. Simulated actuators only.</b> Jogs are time-bounded: diverter {CONTROL_PARAMS.jogDiverterMs} ms, conveyor at most {CONTROL_PARAMS.jogConveyorMaxMs} ms at{' '}
          {CONTROL_PARAMS.jogConveyorSpeed} m/s. They need MANUAL mode, IDLE, E-stop and guard healthy, and air for the cylinders. Controls are read-only while the machine runs.
        </span>
      </div>
      <div className="cols" style={{ ['--n' as string]: 3 }}>
        <Plate title="Diverter A · Y1" flush>
          <Fields cols={2}>
            <Field k="DO_DivA_Extend" v={<Bool v={s.outputs.DO_DivA_Extend} />} />
            <Field k="Position" v={`${Math.round(s.plant.cylA * 100)}`} u="%" />
            <Field k="DI_DivA_Home" v={<Bool v={s.inputs.DI_DivA_Home} />} />
            <Field k="DI_DivA_Extended" v={<Bool v={s.inputs.DI_DivA_Extended} />} />
          </Fields>
          <div className="plate-body">
            <Btn label="Jog extend A" variant="primary" onClick={() => runtime.send({ type: 'JOG_DIVERTER_A' })} disabledReason={blocker} testId="jog-a" />
          </div>
        </Plate>
        <Plate title="Diverter B · Y2" flush>
          <Fields cols={2}>
            <Field k="DO_DivB_Extend" v={<Bool v={s.outputs.DO_DivB_Extend} />} />
            <Field k="Position" v={`${Math.round(s.plant.cylB * 100)}`} u="%" />
            <Field k="DI_DivB_Home" v={<Bool v={s.inputs.DI_DivB_Home} />} />
            <Field k="DI_DivB_Extended" v={<Bool v={s.inputs.DI_DivB_Extended} />} />
          </Fields>
          <div className="plate-body">
            <Btn label="Jog extend B" variant="primary" onClick={() => runtime.send({ type: 'JOG_DIVERTER_B' })} disabledReason={blocker} testId="jog-b" />
          </div>
        </Plate>
        <Plate title="Conveyor · CV1" flush>
          <Fields cols={2}>
            <Field k="DO_ConveyorRun" v={<Bool v={s.outputs.DO_ConveyorRun} />} />
            <Field k="AI_ActualSpeed" v={s.inputs.AI_ActualSpeed.toFixed(2)} u="m/s" />
            <Field k="DI_DriveReady" v={<Bool v={s.inputs.DI_DriveReady} good />} />
            <Field k="AI_EncoderPulses" v={s.inputs.AI_EncoderPulses} />
          </Fields>
          <div className="plate-body btn-row">
            <Btn label="Jog 0.5 s" variant="primary" onClick={() => runtime.send({ type: 'JOG_CONVEYOR', durationMs: 500 })} disabledReason={conveyorBlocker} />
            <Btn label="Jog 2 s" variant="primary" onClick={() => runtime.send({ type: 'JOG_CONVEYOR', durationMs: 2000 })} disabledReason={conveyorBlocker} />
          </div>
        </Plate>
      </div>
      <Plate title="Manual action log" aside={<span>commands, mode changes and refusals</span>} flush className="mt">
        {log.length === 0 ? (
          <div className="empty">
            <strong>No manual actions yet</strong>
            Switch to MANUAL in IDLE, then jog an actuator.
          </div>
        ) : (
          <div>
            {log.map((e) => (
              <div key={e.seq} className="trace-row">
                <span className="t">{fmtTime(e.tMs)}</span>
                <span className={`k k-${e.kind}`}>{e.kind}</span>
                <span>{e.message}</span>
              </div>
            ))}
          </div>
        )}
      </Plate>
    </div>
  );
}
