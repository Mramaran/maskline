import type { Turn } from "../lib/transcript";
import type { PolicyState } from "./ChatPage";

function PolicyLine({ policy, modelVerified }: { policy: PolicyState; modelVerified: boolean }) {
  if (!modelVerified) return <dd className="warn">Model files failed their checksum</dd>;
  switch (policy.state) {
    case "loading":
      return <dd>reading…</dd>;
    case "unset":
      return <dd className="muted">no policy contract configured</dd>;
    case "error":
      return <dd className="warn">could not read: {policy.message}</dd>;
    case "ok":
      return policy.matches ? (
        <dd>
          Policy #{policy.info.id}, {policy.info.modelSize} model
          <small className="ok">Model matches policy</small>
        </dd>
      ) : (
        <dd className="warn">Model does not match policy #{policy.info.id}</dd>
      );
  }
}

type Props = { turns: Turn[]; maskedCount: number; policy: PolicyState; modelVerified: boolean };

export function ChainPanel({ turns, maskedCount, policy, modelVerified }: Props) {
  return (
    <section className="panel chain">
      <header>
        <h2>On chain</h2>
      </header>
      <dl className="facts">
        <dt>Masking</dt>
        <PolicyLine policy={policy} modelVerified={modelVerified} />
        <dt>Messages</dt>
        <dd>{turns.length}</dd>
        <dt>Items masked</dt>
        <dd>{maskedCount}</dd>
        <dt>Receipt</dt>
        <dd>not recorded</dd>
      </dl>
    </section>
  );
}
