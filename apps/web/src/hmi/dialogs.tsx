import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { KeyRound, PenLine, X } from 'lucide-react';
import { DEMO_DISCLAIMER, ROLE_LABEL, type SignMeaning } from '@autoline/contracts';
import { DEMO_USERS } from '@autoline/simulation';
import { runtime } from '../runtime/runtime.ts';
import { closeDialogs } from '../runtime/dialogs.ts';
import { useDialogs, useUi } from '../runtime/hooks.ts';

export const MEANING_TEXT: Record<SignMeaning, string> = {
  PERFORMED: 'I performed this batch and the record is complete and correct.',
  RELEASED: 'I reviewed this batch record, including its deviations and reconciliation, and release the batch.',
};

/** Native modal <dialog>: focus trap, Esc to close and inert background come from the browser. */
function Modal({ title, icon, onClose, children, testId }: { title: string; icon: ReactNode; onClose: () => void; children: ReactNode; testId: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby={`${testId}-h`}
      data-testid={testId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="drawer-head">
        {icon}
        <h2 id={`${testId}-h`}>{title}</h2>
        <button className="btn sm" type="button" onClick={onClose} aria-label="Close">
          <X size={14} aria-hidden />
        </button>
      </div>
      <div className="modal-body">{children}</div>
    </dialog>
  );
}

function LoginDialog() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const r = runtime.send({ type: 'LOGIN', username: username.trim(), password });
    if (r.accepted) closeDialogs();
    else {
      setError(r.reason ?? 'login refused');
      setPassword('');
    }
  };
  return (
    <Modal title="Log in to the HMI" icon={<KeyRound size={16} aria-hidden />} onClose={closeDialogs} testId="login-dialog">
      <form onSubmit={submit} className="modal-form">
        <label htmlFor="login-user">User ID</label>
        <input id="login-user" type="text" autoComplete="off" value={username} onChange={(e) => setUsername(e.target.value)} data-testid="login-user" autoFocus />
        <label htmlFor="login-pass">Password</label>
        <input id="login-pass" type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} data-testid="login-pass" />
        {error ? (
          <div className="reason err" role="alert" data-testid="login-error">
            {error}
          </div>
        ) : null}
        <div className="btn-row">
          <button type="submit" className="btn primary" data-testid="login-submit">
            Log in
          </button>
          <button type="button" className="btn" onClick={closeDialogs}>
            Cancel
          </button>
        </div>
      </form>
      <div className="note" style={{ marginTop: 12 }}>
        <b>Demo accounts.</b> {DEMO_DISCLAIMER} Three failed attempts lock the account; an administrator unlocks it on the Settings page.
        <div className="btn-row" style={{ marginTop: 8 }}>
          {DEMO_USERS.map((u) => (
            <button
              key={u.username}
              type="button"
              className="btn sm"
              onClick={() => {
                setUsername(u.username);
                setPassword(u.password);
                setError(null);
              }}
              data-testid={`demo-${u.username}`}
            >
              {u.username} · {ROLE_LABEL[u.role]}
            </button>
          ))}
        </div>
      </div>
    </Modal>
  );
}

function SignDialog({ batchNo, meaning }: { batchNo: string; meaning: SignMeaning }) {
  const s = useUi().snap;
  const [username, setUsername] = useState(s.gmp.session?.username ?? '');
  const [password, setPassword] = useState('');
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const r = runtime.send({ type: 'SIGN_BATCH', batchNo, meaning, username: username.trim(), password, ...(comment.trim() ? { comment: comment.trim() } : {}) });
    if (r.accepted) closeDialogs();
    else {
      setError(r.reason ?? 'signature refused');
      setPassword('');
    }
  };
  return (
    <Modal title={`Electronic signature · ${meaning}`} icon={<PenLine size={16} aria-hidden />} onClose={closeDialogs} testId="sign-dialog">
      <p style={{ marginTop: 0, fontSize: 13 }}>
        Batch <b className="mono">{batchNo}</b>. Signing binds your name, the time and the meaning below to a hash of the batch record as it is now.
      </p>
      <div className="note" style={{ marginBottom: 10 }}>
        <b>Meaning: {meaning}.</b> {MEANING_TEXT[meaning]}
      </div>
      <form onSubmit={submit} className="modal-form">
        <label htmlFor="sign-user">User ID</label>
        <input id="sign-user" type="text" autoComplete="off" value={username} onChange={(e) => setUsername(e.target.value)} data-testid="sign-user" />
        <label htmlFor="sign-pass">Password (re-enter)</label>
        <input id="sign-pass" type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} data-testid="sign-pass" autoFocus />
        <label htmlFor="sign-comment">Comment (optional)</label>
        <input id="sign-comment" type="text" maxLength={200} value={comment} onChange={(e) => setComment(e.target.value)} />
        {error ? (
          <div className="reason err" role="alert" data-testid="sign-error">
            {error}
          </div>
        ) : null}
        <div className="btn-row">
          <button type="submit" className="btn primary" data-testid="sign-submit">
            Sign
          </button>
          <button type="button" className="btn" onClick={closeDialogs}>
            Cancel
          </button>
        </div>
      </form>
      <p style={{ fontSize: 11.5, color: 'var(--label)', marginBottom: 0 }}>Modelled on 21 CFR Part 11 §11.50 and §11.200. A demonstration, not a validated system.</p>
    </Modal>
  );
}

export function Dialogs() {
  const d = useDialogs();
  return (
    <>
      {d.login ? <LoginDialog /> : null}
      {d.sign ? <SignDialog key={`${d.sign.batchNo}-${d.sign.meaning}`} batchNo={d.sign.batchNo} meaning={d.sign.meaning} /> : null}
    </>
  );
}
