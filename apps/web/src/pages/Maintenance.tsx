import { Factory, MoveRight, Wrench } from 'lucide-react';
import { HEAD_LIST, MECHANICS, tagN, type IoTag, type SimSnapshot } from '@autoline/contracts';
import { runtime } from '../runtime/runtime.ts';
import { useUi } from '../runtime/hooks.ts';
import { Bool, Btn, Field, Fields, ModeMark, Plate, StateMark, fmtVal } from '../ui/kit.tsx';

/** UI hint only; the controller re-checks every jog. */
function jogHint(s: SimSnapshot): string | null {
  if (!s.gmp.session) return 'log in first';
  if (s.gmp.session.role !== 'SUPERVISOR') return 'jogging needs the Supervisor role';
  if (s.mode !== 'MAINTENANCE') return 'select MAINTENANCE mode first';
  if (s.state !== 'STOPPED' && s.state !== 'IDLE') return `needs STOPPED or IDLE (now ${s.state})`;
  return null;
}

function val(s: SimSnapshot, t: IoTag): boolean | number {
  return t in s.inputs ? s.inputs[t as keyof SimSnapshot['inputs']] : s.outputs[t as keyof SimSnapshot['outputs']];
}

function IoRows({ s, tags }: { s: SimSnapshot; tags: IoTag[] }) {
  return (
    <table className="grid">
      <tbody>
        {tags.map((t) => {
          const v = val(s, t);
          return (
            <tr key={t}>
              <td className="tag">{t}</td>
              <td>{typeof v === 'boolean' ? <Bool v={v} /> : <span className="mono">{fmtVal(v, 2)}</span>}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function Maintenance() {
  const { snap: s } = useUi();
  const hint = jogHint(s);
  const modeHint = !s.gmp.session ? 'log in first' : s.gmp.session.role !== 'SUPERVISOR' ? 'mode change needs the Supervisor role' : s.state !== 'STOPPED' && s.state !== 'IDLE' ? `needs STOPPED or IDLE (now ${s.state})` : null;
  const maint = s.mode === 'MAINTENANCE';
  return (
    <div className="page">
      <div className="page-head">
        <h1>Maintenance</h1>
        <StateMark state={s.state} />
        <ModeMark mode={s.mode} />
        <p>Single mechanism moves for set-up and fault finding. Each jog runs one complete, supervised movement; there is no hold-to-run. Production START is refused in MAINTENANCE mode.</p>
      </div>

      <div className="cols" style={{ ['--n' as string]: 3 }}>
        <Plate title="Mode">
          <div className="btn-row">
            <Btn
              label="Production"
              icon={<Factory size={14} aria-hidden />}
              variant={!maint ? 'primary' : ''}
              onClick={() => runtime.send({ type: 'SET_MODE', mode: 'PRODUCTION' })}
              disabledReason={!maint ? 'already PRODUCTION' : modeHint}
              testId="mode-production"
            />
            <Btn
              label="Maintenance"
              icon={<Wrench size={14} aria-hidden />}
              variant={maint ? 'primary' : ''}
              onClick={() => runtime.send({ type: 'SET_MODE', mode: 'MAINTENANCE' })}
              disabledReason={maint ? 'already MAINTENANCE' : modeHint}
              testId="mode-maintenance"
            />
          </div>
          <p style={{ fontSize: 12.5, color: 'var(--label)', marginBottom: 0 }}>Supervisor only. The mode change is written to the audit trail.</p>
        </Plate>

        <Plate title="Jog">
          <div className="btn-row">
            <Btn label="Index one cycle" icon={<MoveRight size={14} aria-hidden />} onClick={() => runtime.send({ type: 'JOG_INDEX' })} disabledReason={hint ?? (s.plant.bottlesInMachine > 0 ? 'bottles in the machine: line clearance first' : null)} testId="jog-index" />
            <Btn label="Nozzle beam down/up" onClick={() => runtime.send({ type: 'JOG_NOZZLE' })} disabledReason={hint} testId="jog-nozzle" />
            <Btn label="Capper down/up" onClick={() => runtime.send({ type: 'JOG_CAPPER' })} disabledReason={hint} testId="jog-capper" />
          </div>
          <h3 className="sub-h">Test reject pusher</h3>
          <div className="btn-row">
            {HEAD_LIST.map((h) => (
              <Btn key={h} size="sm" label={`Pusher ${h}`} onClick={() => runtime.send({ type: 'TEST_REJECT', head: h })} disabledReason={hint} testId={`test-reject-${h}`} />
            ))}
          </div>
        </Plate>

        <Plate title="Consumables" flush>
          <Fields cols={2}>
            <Field k="Tank" v={s.plant.tankPct.toFixed(1)} u="%" big />
            <Field k="Inlet valve" v={s.outputs.DO_TankInletValve ? 'OPEN' : 'closed'} />
            <Field k="Cap chute" v={s.plant.capChute} u={`/ ${MECHANICS.capChuteCapacity}`} />
            <Field k="Infeed queue" v={s.plant.infeedQueue} u={`/ ${MECHANICS.infeedCapacity}`} />
            <Field k="Outfeed table" v={s.plant.outfeedCount} u={`/ ${MECHANICS.outfeedCapacity}`} />
            <Field k="Spilled" v={s.plant.spilledMl.toFixed(0)} u="mL" />
          </Fields>
        </Plate>
      </div>

      <div className="cols mt" style={{ ['--n' as string]: 4 }}>
        <Plate title="Index servo" flush>
          <IoRows s={s} tags={['DO_IndexStart', 'DI_IndexInPosition', 'DI_IndexServoReady', 'DI_IndexServoFault']} />
        </Plate>
        <Plate title="Filling" flush>
          <IoRows s={s} tags={['DO_NozzleDive', 'DI_NozzleBeamUp', 'DI_NozzleBeamDown', 'DI_PumpReady', ...HEAD_LIST.map((h) => tagN('DI_PumpBusy', h) as IoTag)]} />
        </Plate>
        <Plate title="Capping" flush>
          <IoRows s={s} tags={['DO_CapperDown', 'DO_CapperSpin', 'DI_CapperUp', 'DI_CapperDown', ...HEAD_LIST.map((h) => tagN('AI_CapTorque', h) as IoTag)]} />
        </Plate>
        <Plate title="Reject" flush>
          <IoRows s={s} tags={[...HEAD_LIST.map((h) => tagN('DO_RejectPush', h) as IoTag), 'DI_RejectPushersHome', 'DI_RejectConfirm']} />
        </Plate>
      </div>
    </div>
  );
}
