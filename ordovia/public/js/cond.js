/* Ordovia rule builder: "when [field] [is greater than] [3]" instead of typing a formula.
 * It writes and reads the ordinary formula (days > 3), so rules stay compatible; anything it cannot read is shown as a formula to edit by hand. */
(function () {
  'use strict';
  const FB = window.FB;
  const { esc, $, $$ } = FB.ui;

  const KEY = '[a-z_][a-z0-9_.]*';
  const OPS = {
    text: [['eq', 'is'], ['ne', 'is not'], ['contains', 'contains'], ['empty', 'is empty'], ['notempty', 'is filled in']],
    choice: [['eq', 'is'], ['ne', 'is not'], ['empty', 'is empty'], ['notempty', 'is filled in']],
    number: [['eq', 'equals'], ['ne', 'does not equal'], ['gt', 'is greater than'], ['ge', 'is at least'], ['lt', 'is less than'], ['le', 'is at most'], ['empty', 'is empty'], ['notempty', 'is filled in']],
    date: [['eq', 'is'], ['lt', 'is before'], ['gt', 'is after'], ['empty', 'is empty'], ['notempty', 'is filled in']],
    check: [['ticked', 'is ticked'], ['unticked', 'is not ticked']],
    link: [['empty', 'is empty'], ['notempty', 'is filled in']],
  };
  const SYMBOL = { eq: '==', ne: '!=', gt: '>', ge: '>=', lt: '<', le: '<=' };
  const kindOf = (f) => ['select', 'radio'].includes(f.type) ? 'choice' : f.type === 'number' || f.type === 'calc' ? 'number' : f.type === 'date' ? 'date' : f.type === 'checkbox' ? 'check' : ['person', 'record', 'file'].includes(f.type) ? 'link' : 'text';

  const lit = (v) => (v === '@today' ? 'TODAY()' : v !== '' && Number.isFinite(Number(v)) && String(Number(v)) === String(v).trim() ? String(Number(v)) : JSON.stringify(String(v)));
  const rowExpr = (r) => {
    switch (r.op) {
      case 'empty': return `ISEMPTY(${r.key})`;
      case 'notempty': return `NOT(ISEMPTY(${r.key}))`;
      case 'ticked': return r.key;
      case 'unticked': return `NOT(${r.key})`;
      case 'contains': return `CONTAINS(${r.key}, ${JSON.stringify(String(r.value))})`;
      default: return `${r.key} ${SYMBOL[r.op]} ${lit(r.value)}`;
    }
  };
  const toExpr = (rows, joiner) => rows.filter(r => r.key && r.op && (['empty', 'notempty', 'ticked', 'unticked'].includes(r.op) || r.value !== '')).map(rowExpr).join(` ${joiner} `);

  /** Split a formula on top-level "and" / "or" (outside quotes and brackets). Returns { parts, joiner } or null when it mixes both. */
  function split(expr) {
    const parts = []; let depth = 0, q = false, cur = '', joiner = null;
    for (let i = 0; i < expr.length; i++) {
      const ch = expr[i];
      if (ch === '"') { q = !q; cur += ch; continue; }
      if (!q) { if (ch === '(') depth++; if (ch === ')') depth--; }
      const m = !q && depth === 0 ? expr.slice(i).match(/^ (and|or) /i) : null;
      if (m) { const j = m[1].toLowerCase(); if (joiner && joiner !== j) return null; joiner = j; parts.push(cur.trim()); cur = ''; i += m[0].length - 1; continue; }
      cur += ch;
    }
    parts.push(cur.trim());
    return { parts, joiner: joiner || 'and' };
  }
  const unq = (s) => { try { return JSON.parse(s); } catch (e) { return null; } };
  function parseRow(s) {
    let m;
    if ((m = s.match(new RegExp(`^NOT\\(ISEMPTY\\((${KEY})\\)\\)$`)))) return { key: m[1], op: 'notempty', value: '' };
    if ((m = s.match(new RegExp(`^ISEMPTY\\((${KEY})\\)$`)))) return { key: m[1], op: 'empty', value: '' };
    if ((m = s.match(new RegExp(`^NOT\\((${KEY})\\)$`)))) return { key: m[1], op: 'unticked', value: '' };
    if ((m = s.match(new RegExp(`^CONTAINS\\((${KEY}), ("(?:[^"\\\\]|\\\\.)*")\\)$`)))) { const v = unq(m[2]); return v == null ? null : { key: m[1], op: 'contains', value: v }; }
    if ((m = s.match(new RegExp(`^(${KEY}) (==|!=|>=|<=|>|<) (.+)$`)))) {
      const op = Object.keys(SYMBOL).find(k => SYMBOL[k] === m[2]), rhs = m[3].trim();
      if (rhs === 'TODAY()') return { key: m[1], op, value: '@today' };
      if (/^-?\d+(\.\d+)?$/.test(rhs)) return { key: m[1], op, value: rhs };
      const v = rhs[0] === '"' ? unq(rhs) : null;
      return v == null ? null : { key: m[1], op, value: v };
    }
    if ((m = s.match(new RegExp(`^(${KEY})$`)))) return { key: m[1], op: 'ticked', value: '' };
    return null;
  }
  /** formula -> { rows, joiner } or null (not readable by the builder) */
  function parse(expr) {
    expr = String(expr || '').trim();
    if (!expr) return { rows: [], joiner: 'and' };
    const sp = split(expr); if (!sp) return null;
    const rows = sp.parts.map(parseRow);
    return rows.some(r => !r) ? null : { rows, joiner: sp.joiner };
  }

  // ---------------------------------------------------------------- groups: "all of / any of", nested, with NOT – the same as and / or / not / ( ) in a formula
  const complete = (r) => r.key && r.op && (['empty', 'notempty', 'ticked', 'unticked'].includes(r.op) || r.value !== '');
  /** tree -> formula. A group is { joiner: 'and'|'or', not: bool, items: [row | group] }. */
  function groupExpr(g, top) {
    const parts = g.items.map(it => (it.items ? groupExpr(it, false) : complete(it) ? rowExpr(it) : '')).filter(Boolean);
    if (!parts.length) return '';
    let s = parts.join(` ${g.joiner} `);
    if (g.not) return `NOT(${s})`;
    return !top && parts.length > 1 ? `(${s})` : s;
  }
  /** Cut an expression at its top-level " or " first, then " and ": and binds tighter, exactly like the formula engine reads it. */
  function cut(expr, word) {
    const parts = []; let depth = 0, q = false, cur = '';
    for (let i = 0; i < expr.length; i++) {
      const ch = expr[i];
      if (ch === '"') { q = !q; cur += ch; continue; }
      if (!q) { if (ch === '(') depth++; if (ch === ')') depth--; }
      const m = !q && depth === 0 ? expr.slice(i).match(new RegExp(`^ ${word} `, 'i')) : null;
      if (m) { parts.push(cur.trim()); cur = ''; i += m[0].length - 1; continue; }
      cur += ch;
    }
    parts.push(cur.trim());
    return parts;
  }
  /** is the whole text one bracket pair, "( … )" or "NOT( … )"? returns the inside */
  function wrapped(s, prefix) {
    if (!s.startsWith(prefix + '(') || !s.endsWith(')')) return null;
    let depth = 0, q = false;
    for (let i = prefix.length; i < s.length; i++) {
      const ch = s[i];
      if (ch === '"') q = !q;
      if (q) continue;
      if (ch === '(') depth++;
      if (ch === ')') { depth--; if (depth === 0 && i < s.length - 1) return null; }
    }
    return depth === 0 ? s.slice(prefix.length + 1, -1) : null;
  }
  function parseItem(s) {
    s = s.trim();
    const row = parseRow(s); if (row) return row;
    let inner = wrapped(s, 'NOT'); if (inner !== null) { const g = parseGroup(inner); if (!g) return null; return g.not ? { joiner: 'and', not: true, items: [g] } : { joiner: g.joiner, not: true, items: g.items }; }
    inner = wrapped(s, ''); if (inner !== null) return parseGroup(inner);
    return null;
  }
  function parseGroup(expr) {
    expr = String(expr || '').trim();
    if (!expr) return { joiner: 'and', not: false, items: [] };
    const ors = cut(expr, 'or');
    if (ors.length > 1) {
      const items = ors.map(p => { const ands = cut(p, 'and'); if (ands.length === 1) return parseItem(p); const its = ands.map(parseItem); return its.some(x => !x) ? null : { joiner: 'and', not: false, items: its }; });
      return items.some(x => !x) ? null : { joiner: 'or', not: false, items };
    }
    const ands = cut(expr, 'and');
    const items = ands.map(parseItem);
    if (items.length === 1 && items[0] && items[0].items) return items[0];   // one group on its own is the whole rule
    return items.some(x => !x) ? null : { joiner: 'and', not: false, items };
  }
  const parseTree = (expr) => { const g = parseGroup(expr); return g; };
  const toExprTree = (g) => groupExpr(g, true);

  /**
   * Draw the builder into `host`. o = { expr, fields: [{ key, label, type, options }], onChange(expr), empty: 'text shown when there is no rule' }.
   * Rules over a key that is not in `fields` stay readable (shown by their name). The formula is always visible and can be edited by hand
   * ("no code or code"); a formula the blocks cannot show stays a formula.
   */
  function render(host, o) {
    const fields = o.fields || [];
    let root = parseTree(o.expr), raw = root === null;
    const fieldOf = (key) => fields.find(f => f.key === key) || { key, label: key, type: 'text' };
    const emit = () => { o.expr = raw ? o.expr : toExprTree(root); o.onChange(o.expr); };
    const at = (path) => path.split('.').filter(x => x !== '').reduce((g, i) => g.items[Number(i)], root);
    const parentOf = (path) => { const p = path.split('.'); return { g: at(p.slice(0, -1).join('.')), i: Number(p[p.length - 1]) }; };
    const valueInput = (r, p) => {
      const f = fieldOf(r.key), k = kindOf(f);
      if (['empty', 'notempty', 'ticked', 'unticked'].includes(r.op)) return '';
      if (k === 'choice' && (f.options || []).length) return `<select data-p="${p}" data-k="value"><option value="">– choose –</option>${f.options.map(x => `<option ${String(r.value) === String(x) ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`;
      if (k === 'number') return `<input data-p="${p}" data-k="value" type="number" step="any" inputmode="decimal" value="${esc(r.value)}" placeholder="number">`;
      if (k === 'date') return `<span class="cond-date"><select data-p="${p}" data-k="dateMode"><option value="fixed" ${r.value === '@today' ? '' : 'selected'}>this date</option><option value="today" ${r.value === '@today' ? 'selected' : ''}>today</option></select>${r.value === '@today' ? '' : `<input data-p="${p}" data-k="value" type="date" value="${esc(r.value)}">`}</span>`;
      return `<input data-p="${p}" data-k="value" value="${esc(r.value)}" placeholder="value">`;
    };
    const rowHTML = (r, p) => {
      const f = fieldOf(r.key), ops0 = OPS[kindOf(f)], ops = ops0.some(x => x[0] === r.op) ? ops0 : ops0.concat([[r.op, ({ gt: 'is greater than', ge: 'is at least', lt: 'is less than', le: 'is at most' })[r.op] || r.op]]);
      return `<div class="cond-row"><select data-p="${p}" data-k="key">${fields.some(x => x.key === r.key) ? '' : `<option value="${esc(r.key)}" selected>${esc(r.key)}</option>`}${fields.map(x => `<option value="${esc(x.key)}" ${x.key === r.key ? 'selected' : ''}>${esc(x.label || x.key)}</option>`).join('')}</select>
        <select data-p="${p}" data-k="op">${ops.map(([v, l]) => `<option value="${v}" ${v === r.op ? 'selected' : ''}>${l}</option>`).join('')}</select>${valueInput(r, p)}
        <button type="button" class="icon-btn danger" data-del="${p}" title="Remove this part" aria-label="Remove this part">×</button></div>`;
    };
    const groupHTML = (g, p, top) => `<div class="cond-group ${top ? 'top' : ''} ${g.not ? 'neg' : ''}">
      <div class="cond-ghead"><span>${g.not ? 'None of these are true:' : 'This is true when'}</span> <select data-gj="${p}" aria-label="All or any"><option value="and" ${g.joiner === 'and' ? 'selected' : ''}>all of these</option><option value="or" ${g.joiner === 'or' ? 'selected' : ''}>any of these</option></select>
        <label class="check small"><input type="checkbox" data-gn="${p}" ${g.not ? 'checked' : ''}><span>turn around (NOT)</span></label>${top ? '' : `<button type="button" class="icon-btn danger" data-del="${p}" title="Remove this group" aria-label="Remove this group">×</button>`}</div>
      ${g.items.length ? g.items.map((it, i) => (it.items ? groupHTML(it, p ? p + '.' + i : String(i), false) : rowHTML(it, p ? p + '.' + i : String(i)))).join('') : `<p class="small muted">${esc(o.empty || 'No rule.')}</p>`}
      <div class="cond-foot"><button type="button" class="btn small" data-add="${p}">+ ${g.items.length ? 'Add another rule' : 'Add a rule'}</button><button type="button" class="btn small ghost" data-addg="${p}">+ Add a group</button></div></div>`;
    const draw = () => {
      if (raw) {
        host.innerHTML = `<div class="cond"><p class="small muted">This rule is written as a formula:</p><textarea class="mono cond-raw" rows="2" spellcheck="false">${esc(o.expr || '')}</textarea><p class="err small" data-rawerr></p><button type="button" class="btn small ghost" data-rebuild>Show as blocks</button></div>`;
        const ta = $('.cond-raw', host);
        ta.oninput = () => { o.expr = ta.value; $('[data-rawerr]', host).textContent = (FB.expr && FB.expr.check && o.expr.trim() ? FB.expr.check(o.expr) : '') || ''; o.onChange(o.expr); };
        $('[data-rebuild]', host).onclick = () => { const t = parseTree(o.expr); if (!t) { $('[data-rawerr]', host).textContent = 'This formula is too free-form to show as blocks. It stays a formula.'; return; } root = t; raw = false; draw(); };
        return;
      }
      host.innerHTML = `<div class="cond">${groupHTML(root, '', true)}<div class="cond-foot"><span class="small muted cond-formula" title="The same rule as a formula">${toExprTree(root) ? 'Formula: <code>' + esc(toExprTree(root)) + '</code>' : ''}</span><button type="button" class="link-btn small" data-formula>Edit as formula</button></div></div>`;
      $$('[data-p]', host).forEach(inp => inp.onchange = inp.oninput = () => {
        const p = inp.dataset.p, k = inp.dataset.k, r = at(p);
        if (k === 'dateMode') { r.value = inp.value === 'today' ? '@today' : ''; emit(); draw(); return; }
        r[k] = inp.value;
        if (k === 'key') { const ops = OPS[kindOf(fieldOf(r.key))]; if (!ops.some(x => x[0] === r.op)) r.op = ops[0][0]; r.value = ''; emit(); draw(); return; }
        if (k === 'op') { emit(); draw(); return; }
        emit(); const fl = $('.cond-formula', host); if (fl) fl.innerHTML = toExprTree(root) ? 'Formula: <code>' + esc(toExprTree(root)) + '</code>' : '';
      });
      $$('[data-gj]', host).forEach(s => s.onchange = () => { at(s.dataset.gj).joiner = s.value; emit(); draw(); });
      $$('[data-gn]', host).forEach(c => c.onchange = () => { at(c.dataset.gn).not = c.checked; emit(); draw(); });
      $$('[data-del]', host).forEach(b => b.onclick = () => { const { g, i } = parentOf(b.dataset.del); g.items.splice(i, 1); emit(); draw(); });
      $$('[data-add]', host).forEach(b => b.onclick = () => { const g = at(b.dataset.add), f = fields[0] || { key: '', type: 'text' }; g.items.push({ key: f.key, op: OPS[kindOf(f)][0][0], value: '' }); draw(); });
      $$('[data-addg]', host).forEach(b => b.onclick = () => { const g = at(b.dataset.addg), f = fields[0] || { key: '', type: 'text' }; g.items.push({ joiner: 'or', not: false, items: [{ key: f.key, op: OPS[kindOf(f)][0][0], value: '' }] }); draw(); });
      $('[data-formula]', host).onclick = () => { o.expr = toExprTree(root); raw = true; draw(); };
    };
    draw();
  }

  FB.cond = { render, parse, toExpr, kindOf, parseTree, toExprTree };
})();
