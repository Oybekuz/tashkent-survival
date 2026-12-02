// Chat: Enter (or T) opens a line to type in, Enter sends it to everyone on the server, Esc closes it. Lines fade after a
// while; with the box open the last ones stay up. Joins and leaves show as quiet lines. The server limits how fast one
// can write (server/world.go "chat").
export class Chat {
  constructor(game) {
    this.g = game; this.lines = []; this.open = false;
    const el = document.createElement('div'); el.id = 'chat';
    el.innerHTML = '<div class="chat-lines"></div><div class="chat-in hidden"><span>Say:</span><input maxlength="200" autocomplete="off" spellcheck="false"></div>';
    document.body.appendChild(el);
    this.el = el; this.list = el.querySelector('.chat-lines'); this.box = el.querySelector('.chat-in'); this.input = el.querySelector('input');
    this.input.addEventListener('keydown', (e) => {
      e.stopPropagation();                                  // typing does not walk or open windows
      if (e.code === 'Enter' || e.code === 'NumpadEnter') { e.preventDefault(); this.send(); }
      else if (e.code === 'Escape') { e.preventDefault(); this.close(); }
    });
    this.input.addEventListener('keyup', (e) => e.stopPropagation());
    this.input.addEventListener('blur', () => { if (this.open) setTimeout(() => this.open && this.close(), 0); });
  }
  // from the game's key handler: opens the box (true = the key is used)
  onKey(e) {
    const g = this.g;
    if (this.open || !g.running || !g.mp || g.ui.menu || g.ui.win || g.player.dead) return false;
    if (e.code !== 'Enter' && e.code !== 'NumpadEnter' && e.code !== 'KeyT') return false;
    e.preventDefault(); this.show(); return true;
  }
  show() {
    this.open = true; this.box.classList.remove('hidden'); this.el.classList.add('open');
    this.g.input.keys = {};                                  // stop walking while typing
    this.input.value = ''; this.input.focus();
    for (const l of this.lines) l.el.style.opacity = 1;
  }
  close() {
    this.open = false; this.box.classList.add('hidden'); this.el.classList.remove('open'); this.input.blur();
    const c = this.g.renderer && this.g.renderer.domElement; if (c && !document.pointerLockElement && this.g.ui.relock) this.g.ui.relock();
  }
  send() {
    const t = this.input.value.trim();
    if (t && this.g.mp) this.g.mp.net.chat(t.slice(0, 200));
    this.close();
  }
  // a line from the server: name '' = a note from the server itself
  add(name, text, cls) {
    const d = document.createElement('div'); d.className = cls || (name ? '' : 'sys');
    if (name) { const b = document.createElement('b'); b.textContent = name + ': '; d.appendChild(b); }
    d.appendChild(document.createTextNode(text));
    this.list.appendChild(d);
    this.lines.push({ el: d, t: 14 });
    while (this.lines.length > 40) this.lines.shift().el.remove();
    this.list.scrollTop = this.list.scrollHeight;
    if (name && this.g.audio) this.g.audio.play('ui', undefined, undefined, 0.4);
  }
  update(dt) {
    for (const l of this.lines) {
      if (this.open) continue;
      l.t -= dt; l.el.style.opacity = l.t > 1.5 ? 1 : Math.max(0, l.t / 1.5);
    }
  }
}
