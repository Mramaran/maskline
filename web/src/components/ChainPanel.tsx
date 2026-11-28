import type { Turn } from "../lib/transcript";

export function ChainPanel({ turns, maskedCount }: { turns: Turn[]; maskedCount: number }) {
  return (
    <section className="panel chain">
      <header>
        <h2>On chain</h2>
      </header>
      <dl className="facts">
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
