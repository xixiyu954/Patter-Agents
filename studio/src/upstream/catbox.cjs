// CatBox contributors • MIT • see CatBox-LICENSE.txt
// platform/lib/agent/handoff.mjs @ a25cc5e8132dc9266a858b1951c85e02634fef35
// Renderer subset. No filesystem, process launch, session discovery or shell commands.
// 一段对话读出来的东西：turns 一问一答（at 是时间，读不到是 0），files 改过的文件，commands 跑过的命令（failed 失败了）
const work = () => ({ turns: [], files: [], commands: [] });
const FILE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const userText = t => String(t || '').replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim();

// Claude 对话记录（jsonl）
function claudeWork(text) {
  const w = work(), byId = new Map();
  for (const line of String(text).split('\n')) {
    let o; try { o = JSON.parse(line); } catch { continue; }
    if (!o || o.isSidechain || o.isMeta || o.isCompactSummary) continue;
    const at = Date.parse(o.timestamp) || 0, content = o.message?.content;
    if (o.type === 'user') {
      if (typeof content === 'string') { const t = userText(content); if (t && !t.startsWith('<')) w.turns.push({ who: 'me', text: t, at }); continue; }
      for (const b of Array.isArray(content) ? content : []) {
        if (b.type === 'tool_result' && b.is_error && byId.has(b.tool_use_id)) byId.get(b.tool_use_id).failed = true;
        else if (b.type === 'text') { const t = userText(b.text); if (t && !t.startsWith('<') && !/^\[Request interrupted/.test(t)) w.turns.push({ who: 'me', text: t, at }); }
      }
    } else if (o.type === 'assistant') {
      for (const b of Array.isArray(content) ? content : []) {
        if (b.type === 'text' && b.text?.trim()) {
          const last = w.turns.at(-1);
          if (last?.who === 'ai' && last.mid && last.mid === o.message?.id) last.text += `\n\n${b.text.trim()}`;
          else w.turns.push({ who: 'ai', text: b.text.trim(), at, mid: o.message?.id });
        } else if (b.type === 'tool_use') {
          const i = b.input || {};
          if (FILE_TOOLS.has(b.name) && (i.file_path || i.notebook_path)) w.files.push({ path: i.file_path || i.notebook_path, at });
          if (b.name === 'Bash' && i.command) { const c = { cmd: i.command, failed: false, at }; w.commands.push(c); byId.set(b.id, c); }
        }
      }
    }
  }
  for (const t of w.turns) delete t.mid;
  return w;
}
// Codex 对话记录（rollout-*.jsonl）；它自己塞进去的环境说明（< 开头的）不算。命令和改文件的写法几个版本不一样，认得出的都记
function codexWork(text) {
  const w = work(), byId = new Map();
  let cwd = '', id = '';
  for (const line of String(text).split('\n')) {
    let d; try { d = JSON.parse(line); } catch { continue; }
    const p = d?.payload || {}, at = Date.parse(d.timestamp) || 0;
    if (d.type === 'session_meta') { cwd = p.cwd || cwd; id = p.id || id; continue; }
    if (d.type === 'response_item' && p.type === 'message' && ['user', 'assistant'].includes(p.role)) {
      const t = (p.content || []).filter(c => c && typeof c.text === 'string').map(c => c.text).join('\n').trim();
      if (t && !t.startsWith('<')) w.turns.push({ who: p.role === 'user' ? 'me' : 'ai', text: t, at });
      continue;
    }
    // 老写法：function_call shell，参数里 command 是一组词
    if (d.type === 'response_item' && p.type === 'function_call' && /shell|exec/.test(p.name || '')) {
      let a = {}; try { a = JSON.parse(p.arguments || '{}'); } catch { /* 读不出就不记 */ }
      const cmd = Array.isArray(a.command) ? a.command.join(' ') : a.cmd || a.command || '';
      if (cmd) { const c = { cmd, failed: false, at }; w.commands.push(c); byId.set(p.call_id, c); }
      continue;
    }
    if (d.type === 'response_item' && p.type === 'function_call_output' && byId.has(p.call_id)) {
      const out = typeof p.output === 'string' ? p.output : JSON.stringify(p.output || '');
      if (/"exit_code":\s*[1-9]|Exit code:\s*[1-9]/.test(out)) byId.get(p.call_id).failed = true;
      continue;
    }
    if (d.type === 'response_item' && p.type === 'custom_tool_call' && p.name === 'apply_patch') {
      for (const m of String(p.input || '').matchAll(/^\*\*\* (?:Update|Add|Delete) File: (.+)$/gm)) w.files.push({ path: m[1].trim(), at });
      continue;
    }
    // 新写法：event_msg 里完成的条目
    const item = d.type === 'event_msg' && p.type === 'item_completed' ? p.item || {} : null;
    if (item && /command/i.test(item.type || '') && item.command) w.commands.push({ cmd: item.command, failed: Number(item.exitCode ?? item.exit_code ?? 0) !== 0, at });
    if (item && /file.?change|patch/i.test(item.type || '')) for (const c of item.changes || []) if (c?.path) w.files.push({ path: c.path, at });
  }
  return { cwd, id, ...w };
}
// 原话排成 markdown；最多留 limit 个字，从最近的往前留。回 { text, kept }
function transcript(turns, from, limit) {
  const said = turns.map(t => `**${t.who === 'me' ? '我' : from}**：${t.text}`);
  let body = '', kept = 0;
  for (let i = said.length - 1; i >= 0 && body.length + said[i].length < limit; i--) { body = `${said[i]}\n\n${body}`; kept++; }
  return { text: body.trim(), kept };
}
module.exports={claudeWork,codexWork,transcript}
