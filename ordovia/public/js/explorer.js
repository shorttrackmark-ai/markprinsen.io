/* Explorer: folders like Windows Explorer, for processes, forms and classes, files and dashboards.
 * A tree on the left, the folder's contents on the right, breadcrumbs on top. Drag items or folders onto a folder to move them
 * (or use "Move to…" where dragging is not possible). Folders can be any depth and are not tied to departments. */
(function () {
  'use strict';
  const FB = window.FB;
  const { esc, $, $$, toast, modal } = FB.ui;
  const api = FB.api;
  const MIME = 'application/x-ordovia-move';

  /**
   * FB.explorer(host, o) → { refresh() }
   *  o.section      'process' | 'data' | 'file' | 'dashboard'
   *  o.items        every item the person may see: { id, folder_id, ... }
   *  o.visible(it)  the page's own filters (search text, department, status)
   *  o.searching()  true while a search text is typed: then all folders are searched and each hit says where it is
   *  o.renderItems(host, items, { searching, path(it) })   draw the items of the folder (rows must carry rowAttr: data-drag="ID" draggable="true")
   *  o.onChanged()  after something moved or a folder changed
   *  o.noun         'processes' (for sentences)
   */
  FB.explorer = async (host, o) => {
    const admin = FB.isAdmin(), key = 'ord_folder_' + o.section;
    let folders = (await api.get('/folders?section=' + o.section)).folders;
    let sel = null; try { const v = sessionStorage.getItem(key); sel = v ? Number(v) : null; } catch (e) { /* ignore */ }
    if (sel && !folders.some(f => f.id === sel)) sel = null;
    const openKey = key + '_open'; let open = new Set(); try { open = new Set(JSON.parse(sessionStorage.getItem(openKey) || '[]')); } catch (e) { /* ignore */ }
    const remember = () => { try { sessionStorage.setItem(key, sel || ''); sessionStorage.setItem(openKey, JSON.stringify([...open])); } catch (e) { /* ignore */ } };

    const byId = () => new Map(folders.map(f => [f.id, f]));
    const kids = (id) => folders.filter(f => (f.parent_id || null) === (id || null));
    const pathOf = (id) => { const m = byId(), out = []; for (let c = m.get(id), g = 0; c && g++ < 50; c = c.parent_id ? m.get(c.parent_id) : null) out.unshift(c); return out; };
    const descendants = (id) => { const out = new Set([id]); const walk = (p) => kids(p).forEach(k => { out.add(k.id); walk(k.id); }); walk(id); return out; };
    const count = (id) => { const set = descendants(id); return o.items.filter(i => o.visible(i) && set.has(i.folder_id)).length; };
    const unfiled = () => o.items.filter(i => o.visible(i) && !i.folder_id).length;

    const post = async (path, body, method = 'post') => { try { await api[method](path, body); folders = (await api.get('/folders?section=' + o.section)).folders; return true; } catch (e) { toast(e.message, 'error'); return false; } };
    const changed = async () => { if (o.onChanged) await o.onChanged(); };

    // ---- moving
    const moveItems = async (ids, target) => { if (await post('/admin/folders/move', { section: o.section, ids, folder_id: target || null })) { toast(ids.length === 1 ? 'Moved' : ids.length + ' moved', 'ok'); await changed(); } };
    const moveFolder = async (id, target) => { if (id === target) return; if (await post('/admin/folders/' + id, { parent_id: target || null }, 'put')) { if (target) open.add(target); toast('Moved', 'ok'); draw(); } };
    /** A small chooser for "Move to…": the tree, one click. */
    const chooser = (title, current, done) => {
      const m = modal(title, '<div id="mvTree" class="tree-pick"></div>');
      const node = (id, depth) => kids(id).map(f => `<li style="padding-left:${depth * 16}px"><button type="button" class="tree-pick-btn" data-to="${f.id}">▸ ${esc(f.name)}</button></li>${node(f.id, depth + 1)}`).join('');
      $('#mvTree', m.root).innerHTML = `<ul class="plain-list"><li><button type="button" class="tree-pick-btn" data-to="">▸ <b>${esc(FB.t ? 'The top' : 'The top')}</b></button></li>${node(null, 1)}</ul>`;
      $$('[data-to]', m.root).forEach(b => b.onclick = () => { m.close(); done(b.dataset.to ? Number(b.dataset.to) : null); });
      void current;
    };
    FB.explorerMove = (ids) => chooser('Move to…', null, (to) => moveItems(ids, to));

    // ---- folder actions
    const nameDialog = (title, value, ok) => {
      const m = modal(title, `<form id="fnForm"><label>Name<input name="name" required maxlength="60" value="${esc(value || '')}" autocomplete="off"></label><div class="form-actions"><button class="btn primary">Save</button></div></form>`);
      const f = $('#fnForm', m.root); f.name.focus(); f.name.select();
      f.onsubmit = async (e) => { e.preventDefault(); if (await ok(f.name.value.trim())) m.close(); };
    };
    const newFolder = () => nameDialog('New folder', '', async (name) => { const r = await post('/admin/folders', { section: o.section, parent_id: sel, name }); if (r && sel) open.add(sel); draw(); return r; });
    const rename = (id) => nameDialog('Rename folder', byId().get(id).name, async (name) => { const r = await post('/admin/folders/' + id, { name }, 'put'); draw(); return r; });
    const remove = async (id) => {
      const f = byId().get(id);
      if (!confirm(`Delete the folder “${f.name}”? Nothing in it is deleted: it all moves up one level.`)) return;
      if (await post('/admin/folders/' + id, undefined, 'del')) { if (sel === id) sel = f.parent_id || null; remember(); await changed(); }
    };

    // ---- drawing
    function treeHtml(parent, depth) {
      return kids(parent).map(f => {
        const k = kids(f.id), isOpen = open.has(f.id), n = count(f.id);
        return `<li><div class="tree-node ${sel === f.id ? 'on' : ''}" data-folder="${f.id}" data-drop="${f.id}" ${admin ? `draggable="true" data-fdrag="${f.id}"` : ''} style="padding-left:${6 + depth * 14}px">
          <button type="button" class="tree-toggle" data-toggle="${f.id}" ${k.length ? '' : 'disabled'} aria-label="Open or close">${k.length ? (isOpen ? '▾' : '▸') : ''}</button><span class="tree-ico">▣</span><span class="tree-name">${esc(f.name)}</span><span class="tree-n">${n || ''}</span></div>
          ${k.length && isOpen ? `<ul>${treeHtml(f.id, depth + 1)}</ul>` : ''}</li>`;
      }).join('');
    }
    function crumbsHtml() {
      const p = sel ? pathOf(sel) : [];
      return `<nav class="crumbs-bar" aria-label="Folder"><a href="#" data-folder="" data-drop="">${esc(o.root || 'All')}</a>${p.map(f => ` <span class="muted">›</span> <a href="#" data-folder="${f.id}" data-drop="${f.id}">${esc(f.name)}</a>`).join('')}
        ${admin ? `<span class="crumb-actions">${sel ? '<button type="button" class="btn small ghost" data-act="rename">Rename</button><button type="button" class="btn small ghost" data-act="movefolder">Move…</button><button type="button" class="btn small ghost danger" data-act="delete">Delete folder</button>' : ''}<button type="button" class="btn small" data-act="new">+ New folder</button></span>` : ''}</nav>`;
    }
    function draw() {
      remember();
      const searching = o.searching && o.searching();
      const here = searching ? o.items.filter(o.visible) : o.items.filter(i => o.visible(i) && (i.folder_id || null) === (sel || null));
      const subs = searching ? [] : kids(sel);
      const hasFolders = folders.length > 0;
      const plain = !admin && !hasFolders;   // somebody who only reads, and nothing is in folders: just the list, no folder furniture
      host.innerHTML = `<div class="explorer ${plain ? 'plain' : ''}">${plain ? '' : `<aside class="tree" aria-label="Folders"><div class="tree-head"><span>Folders</span></div>
          <ul class="tree-list"><li><div class="tree-node ${!sel ? 'on' : ''}" data-folder="" data-drop=""><span class="tree-ico">⌂</span><span class="tree-name">${esc(o.root || 'All')}</span><span class="tree-n">${unfiled() || ''}</span></div></li>${treeHtml(null, 0)}</ul>
          ${admin && !hasFolders && o.items.length ? '<div class="tree-hint"><p class="small muted">Put things in folders, as deep as you like.</p><button type="button" class="btn small" data-act="fromareas">A folder for each department</button></div>' : ''}</aside>`}
        <section class="exp-main">${searching ? `<p class="muted small">Results from all folders${here.length ? ' · ' + here.length : ''}</p>` : (hasFolders ? crumbsHtml() : '')}
          ${subs.length ? `<div class="folder-cards">${subs.map(f => `<div class="folder-card" data-folder="${f.id}" data-drop="${f.id}" ${admin ? `draggable="true" data-fdrag="${f.id}"` : ''}><span class="tree-ico">▣</span><b>${esc(f.name)}</b><span class="muted small">${count(f.id)} ${esc(o.noun || 'items')}</span></div>`).join('')}</div>` : ''}
          <div id="expItems"></div></section></div>`;
      const path = (it) => (it.folder_id ? pathOf(it.folder_id).map(f => f.name).join(' / ') : '');
      if (here.length || !subs.length) o.renderItems($('#expItems', host), here, { searching, path });
      else $('#expItems', host).innerHTML = '';
      wire();
    }
    function wire() {
      $$('[data-folder]', host).forEach(el => el.onclick = (e) => { if (e.target.closest('[data-toggle]')) return; e.preventDefault(); sel = el.dataset.folder ? Number(el.dataset.folder) : null; if (sel) { open.add(sel); pathOf(sel).forEach(f => open.add(f.id)); } draw(); });
      $$('[data-toggle]', host).forEach(b => b.onclick = (e) => { e.stopPropagation(); const id = Number(b.dataset.toggle); if (open.has(id)) open.delete(id); else open.add(id); draw(); });
      $$('[data-act]', host).forEach(b => b.onclick = async () => {
        const a = b.dataset.act;
        if (a === 'new') newFolder(); else if (a === 'rename') rename(sel); else if (a === 'delete') remove(sel);
        else if (a === 'movefolder') chooser('Move folder to…', sel, (to) => moveFolder(sel, to));
        else if (a === 'fromareas') { try { const r = await api.post('/admin/folders/from-areas', {}); toast(r.made + ' folders made', 'ok'); folders = (await api.get('/folders?section=' + o.section)).folders; await changed(); } catch (e) { toast(e.message, 'error'); } }
      });
      $$('[data-move]', host).forEach(b => b.onclick = (e) => { e.stopPropagation(); FB.explorerMove([Number(b.dataset.move)]); });
    }
    // dragging (events are caught on the host, so redrawn rows keep working)
    let dragging = false;
    host.addEventListener('dragstart', (e) => {
      const it = e.target.closest && e.target.closest('[data-drag]'), fd = e.target.closest && e.target.closest('[data-fdrag]');
      if (!it && !fd) return;
      dragging = true; e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData(MIME, JSON.stringify(it ? { section: o.section, ids: [Number(it.dataset.drag)] } : { section: o.section, folder: Number(fd.dataset.fdrag) }));
      e.dataTransfer.setData('text/plain', (it || fd).textContent.trim().slice(0, 60));
      (it || fd).classList.add('dragging');
    });
    host.addEventListener('dragend', () => { dragging = false; $$('.dragging, .drop-on', host).forEach(x => x.classList.remove('dragging', 'drop-on')); });
    host.addEventListener('dragover', (e) => { const t = e.target.closest && e.target.closest('[data-drop]'); if (!dragging || !t) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; $$('.drop-on', host).forEach(x => x !== t && x.classList.remove('drop-on')); t.classList.add('drop-on'); });
    host.addEventListener('dragleave', (e) => { const t = e.target.closest && e.target.closest('[data-drop]'); if (t && !t.contains(e.relatedTarget)) t.classList.remove('drop-on'); });
    host.addEventListener('drop', async (e) => {
      const t = e.target.closest && e.target.closest('[data-drop]'); if (!t) return;
      e.preventDefault(); t.classList.remove('drop-on');
      let p; try { p = JSON.parse(e.dataTransfer.getData(MIME)); } catch (err) { return; }
      if (!p || p.section !== o.section) return;
      const target = t.dataset.drop ? Number(t.dataset.drop) : null;
      if (p.folder) await moveFolder(p.folder, target); else if (p.ids) await moveItems(p.ids, target);
    });
    draw();
    return { refresh: draw, folders: () => folders, selected: () => sel, select: (id) => { sel = id; draw(); } };
  };
})();
