/**
 * What this page holds that nobody has taken yet: an operator's changes behind their toast's Undo (app/root/subscriptions/
 * pending-writes.ts), a register's last marks (teacher/attendance/register.tsx). Each adds how to send its own, which answers
 * whether all of that was taken, and says it where it was not; what has been sent stays until it is answered. The update
 * notice's Refresh (components/app-runtime.tsx) has it all sent before it loads the page again: that is the app's own doing, so
 * it can wait for the answers, ask again for what the page took in meanwhile, and leave the page as it is where one is a
 * refusal. A page that a person leaves cannot wait; there each sends its own as the browser says that the page goes.
 */
type Send = () => Promise<boolean> | undefined;
const holders = new Set<Send>();

/** Adds how to send what one part of the page holds, which answers undefined while that is nothing; the answer takes it away again. */
export function addUnsent(send: Send): () => void {
  holders.add(send);
  return () => void holders.delete(send);
}

let untaken = 0;

/** Keeps what is on its way until it is answered: `taken`, whether it was taken. */
export function untilAnswered(taken: Promise<boolean>): Promise<boolean> {
  void taken.then((all) => void (untaken += all ? 0 : 1)).finally(addUnsent(() => taken));
  return taken;
}

/** How many of those answers, so far, said that it was not taken. */
export const notTaken = (): number => untaken;

/** Sends all that the page holds, and answers whether every part of it was taken; undefined where it holds nothing. */
export function sendUnsent(): Promise<boolean> | undefined {
  const sent = [...holders].flatMap((send) => send() ?? []);
  return sent.length > 0 ? Promise.all(sent).then((all) => all.every(Boolean)) : undefined;
}
