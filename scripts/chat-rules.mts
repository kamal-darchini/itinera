import { askSystemPrompt, askTools, askReplyTool } from '../lib/ask/schema.ts';
const out: string[] = [];
const sys = askSystemPrompt({ onePage: true });
out.push('## 1. System prompt (sent on every chat turn)\n');
for (const l of sys.split('\n')) out.push('- ' + l);
const walk = (name: string, schema: any, depth: number) => {
  const props = schema?.properties || schema?.items?.properties;
  if (!props) return;
  for (const [k, v] of Object.entries<any>(props)) {
    const d = v.description ? ': ' + v.description : '';
    const en = v.enum ? ` [${v.enum.join(' | ')}]` : '';
    out.push(`${'  '.repeat(depth)}- \`${k}\`${en}${d}`);
    walk(k, v, depth + 1);
  }
};
out.push('\n## 2. Tools (20) and their field notes\n');
for (const t of [...askTools({ onePage: true }), askReplyTool({ onePage: true })] as any[]) {
  out.push(`### ${t.name}\n\n${t.description}\n`);
  walk(t.name, t.input_schema, 0);
  out.push('');
}
console.log(out.join('\n'));
