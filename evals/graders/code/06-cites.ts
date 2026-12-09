// Code grader, dimension `cites`: is every cited id a real option or place. Scores one case run.
import { type Grader, all, same } from '../types.ts';

/** The cites the model sent in its final reply (reply tool input, or a JSON text reply). */
function rawCites(resp: any): string[] {
  const content = Array.isArray(resp?.content) ? resp.content : [];
  let reply: any = content.find((b: any) => b.type === 'tool_use' && b.name === 'reply')?.input;
  if (!reply) { try { reply = JSON.parse(content.find((b: any) => b.type === 'text')?.text || 'null'); } catch { reply = null; } }
  return (Array.isArray(reply?.cites) ? reply.cites : []).filter((c: any) => c && typeof c.id === 'string').map((c: any) => c.id);
}

export default {
  dimension: 'cites',
  about: 'every id the model cited is a real option or place (none dropped by the loop), and the expected ids when the case names them',
  grade({ expect: e, run }) {
    const raw = rawCites(run.session.responses.at(-1));
    const kept = (run.r.body.cites || []).map((x: any) => x.id);
    if (!raw.length && !e.cites) return null;
    const lost = raw.filter((id) => !kept.includes(id));
    return all([
      [!lost.length, `cited unknown ids ${JSON.stringify(lost)}`],
      [!e.cites || same(kept, e.cites), `cites ${JSON.stringify(kept)}, expected ${JSON.stringify(e.cites)}`],
    ]);
  },
} satisfies Grader;
