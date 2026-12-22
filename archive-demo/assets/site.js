"use strict";
(() => {
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const clock = s => Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
const lineAt = (starts, t) => { let k = -1; while (k + 1 < starts.length && starts[k + 1] <= t + .05) k++; return k; };

/* ---------- one item: the player and the words ---------- */
const sound = $("#sound");
if (sound) {
  const rows = $$(".spoken li"), starts = rows.map(r => +r.dataset.t), ends = rows.map(r => +r.dataset.e);
  let now = -1, follow = null, playBtn, bar, time, waiting = 0;
  const seek = t => {
    waiting = t;
    const go = () => { sound.currentTime = t; paint(); };
    sound.readyState ? go() : sound.addEventListener("loadedmetadata", go, {once: true});
  };
  const play = () => sound.play().catch(() => { if (playBtn) playBtn.textContent = "Play from " + clock(waiting); });
  const show = (r, now) => {
    const box = r.getBoundingClientRect(), top = sound.tagName === "AUDIO" ? $(".player").offsetHeight + 20 : 20;
    if (box.top < top || box.bottom > innerHeight - 60)
      scrollBy({top: box.top - Math.max(top, innerHeight * .35), behavior: now || matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"});
  };
  const paint = () => {
    const t = sound.currentTime;
    if (bar) {
      bar.max = sound.duration || 0; bar.value = t;
      bar.setAttribute("aria-valuetext", `${clock(t)} of ${clock(sound.duration || 0)}`);
      time.textContent = `${clock(t)} / ${clock(sound.duration || 0)}`;
    }
    let k = lineAt(starts, t);
    if (k >= 0 && t > ends[k] + .3) k = -1;
    if (k === now) return;
    if (rows[now]) { rows[now].classList.remove("on"); rows[now].removeAttribute("aria-current"); }
    now = k;
    if (rows[k]) {
      rows[k].classList.add("on"); rows[k].setAttribute("aria-current", "true");
      if (!sound.paused && (!follow || follow.checked)) show(rows[k]);
    }
  };
  if (sound.tagName === "AUDIO") {
    sound.controls = false;
    playBtn = el("button", {type: "button", className: "play", textContent: "Play"});
    bar = el("input", {type: "range", min: 0, max: 0, step: "any", value: 0});
    bar.setAttribute("aria-label", "Place in the recording");
    time = el("output", {textContent: "0:00"}); time.setAttribute("aria-live", "off");
    const back = el("button", {type: "button", textContent: "Back"});
    back.setAttribute("aria-label", "Back 5 seconds");
    const slow = el("input", {type: "checkbox"});
    follow = el("input", {type: "checkbox", checked: true});
    $(".player").append(el("div", {className: "controls"}, playBtn, back, bar, time,
      el("div", {className: "extra"}, el("label", {}, slow, "Slower"), ...(rows.length ? [el("label", {}, follow, "Follow the words")] : []))));
    playBtn.onclick = () => sound.paused ? play() : sound.pause();
    bar.oninput = () => { sound.currentTime = +bar.value; };
    bar.onkeydown = ev => {
      const d = {ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5}[ev.key];
      if (d) { ev.preventDefault(); sound.currentTime = Math.max(0, Math.min(sound.duration || 0, sound.currentTime + d)); }
    };
    back.onclick = () => { sound.currentTime = Math.max(0, sound.currentTime - 5); };
    slow.onchange = () => { sound.playbackRate = slow.checked ? .75 : 1; };
    for (const n of ["play", "pause", "ended"]) sound.addEventListener(n, () => { playBtn.textContent = sound.paused ? "Play" : "Pause"; });
  }
  for (const n of ["timeupdate", "seeking", "loadedmetadata", "durationchange"]) sound.addEventListener(n, paint);
  // timeupdate only comes four times a second, which looks late on short lines
  sound.addEventListener("play", function tick() { if (!sound.paused) { paint(); requestAnimationFrame(tick); } });
  rows.forEach((r, k) => r.addEventListener("click", ev => {
    if (String(getSelection())) return;
    ev.preventDefault();
    seek(starts[k]); play();
  }));
  const jump = () => {
    const m = location.hash.match(/^#t=(\d+(?:\.\d+)?)$/);
    if (!m) return;
    const k = lineAt(starts, +m[1]);
    seek(+m[1]);
    if (rows[k]) { // twice, because the page moves a little when the font arrives
      show(rows[k], true);
      document.fonts.ready.then(() => requestAnimationFrame(() => show(rows[k], true)));
    }
    play();
  };
  addEventListener("hashchange", jump);
  jump();
}

/* ---------- search ---------- */
const form = $("#search");
if (form && window.ARCHIVE) {
  // Letters match with or without their accents. Only Latin accents are dropped: in Bangla or Hindi the marks are vowels.
  const plain = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC").toLowerCase().replace(/[’‘ʼ`]/g, "'");
  const LETTER = /[\p{L}\p{M}\p{N}]/u;
  const terms = q => plain(q).split(/[^\p{L}\p{M}\p{N}']+/u).map(t => t.replace(/^'+|'+$/g, "")).filter(Boolean);
  const at = (text, t, from = 0) => { // where a word starting with t begins
    for (let k = text.indexOf(t, from); k >= 0; k = text.indexOf(t, k + 1)) if (!k || !LETTER.test(text[k - 1])) return k;
    return -1;
  };
  const all = (text, ts) => ts.every(t => at(text, t) >= 0);
  const marked = (text, ts) => { // wrap the found words, keeping the accents people wrote
    let flat = "", from = [];
    let pos = 0;
    for (const ch of text.match(/\P{M}[\u0300-\u036f]*|[^]/gu) || []) { const p = plain(ch); for (let k = 0; k < p.length; k++) from.push(pos); flat += p; pos += ch.length; }
    from.push(text.length);
    const hits = [];
    for (const t of ts) for (let k = at(flat, t); k >= 0; k = at(flat, t, k + 1)) {
      let end = k + t.length; while (end < flat.length && LETTER.test(flat[end])) end++;
      hits.push([from[k], from[end]]);
    }
    hits.sort((a, b) => a[0] - b[0]);
    const out = []; let last = 0;
    for (const [a, b] of hits) if (a >= last) { out.push(text.slice(last, a), el("mark", {textContent: text.slice(a, b)})); last = b; }
    return [...out, text.slice(last)];
  };
  const items = window.ARCHIVE.map(i => ({...i, flat: plain(i.x), cues: i.c.map(c => [plain(c[2]), plain(c[3])])}));
  const tiles = new Map($$("#found li").map(li => [li.dataset.id, li]));
  const q = $("#q"), picks = $$(".filters select"), heard = $("#heard"), list = $("ol", heard), dock = $("#dock"), LIMIT = 30;

  /* the small player at the bottom of the results */
  let audio, current, cur, button, timer;
  const stop = () => { if (audio) audio.pause(); };
  const draw = () => {
    if (!current) return;
    const k = lineAt(current.c.map(c => c[0]), audio.currentTime), c = current.c[Math.max(k, 0)];
    if (k !== cur) { cur = k; dock.line.textContent = c[2] || c[3]; dock.line.lang = c[2] ? current.la : current.lb; dock.line.dir = "auto"; }
    dock.link.href = `${current.u}#t=${Math.max(0, audio.currentTime).toFixed(1)}`;
    if (!audio.paused) timer = requestAnimationFrame(draw);
  };
  const label = () => {
    const on = audio && !audio.paused;
    dock.btn.textContent = on ? "Pause" : "Play";
    if (button) button.textContent = on ? "Pause" : button.dataset.say;
  };
  const start = (item, t, b) => {
    if (!audio) {
      audio = new Audio(); // plays the sound of a film too
      dock.btn = el("button", {type: "button"}); dock.line = el("p"); dock.link = el("a");
      dock.append(dock.btn, dock.line, dock.link);
      dock.btn.onclick = () => audio.paused ? audio.play() : audio.pause();
      for (const n of ["play", "pause", "ended"]) audio.addEventListener(n, () => { label(); cancelAnimationFrame(timer); draw(); });
    }
    if (button && button !== b) button.textContent = button.dataset.say;
    button = b;
    if (current !== item) {
      stop();
      audio.src = item.a || (item.v.find(v => audio.canPlayType(v[1])) || item.v[0])[0];
      current = item;
    }
    cur = null;
    dock.link.textContent = `Open “${item.title}”`;
    dock.hidden = false; document.body.classList.add("docked");
    const go = () => { audio.currentTime = t; audio.play().catch(label); };
    audio.readyState ? go() : audio.addEventListener("loadedmetadata", go, {once: true});
    draw();
  };

  const run = () => {
    const ts = terms(q.value), want = picks.filter(p => p.value).map(p => [p.name, p.value]);
    const fit = items.filter(i => want.every(([k, v]) => i.f[k].includes(v)));
    const spoken = [], kept = new Set();
    for (const i of fit) {
      if (!ts.length || all(i.flat, ts)) kept.add(i);
      if (ts.length) i.cues.forEach(([a, b], k) => {
        const n = i.cues[k + 1] || ["", ""];
        // a phrase may run on into the next line, so look at two lines together
        const hit = (x, y) => all(x, ts) || (ts.length > 1 && ts.some(t => at(x, t) >= 0) && ts.some(t => at(x, t) < 0) && !all(y, ts) && all(x + " " + y, ts));
        if (hit(a, n[0]) || hit(b, n[1])) { spoken.push([i, k]); kept.add(i); }
      });
    }
    list.replaceChildren(...spoken.slice(0, LIMIT).map(([i, k]) => {
      const [t, , a, b] = i.c[k], say = "Play from " + clock(t);
      const btn = el("button", {type: "button", textContent: say});
      btn.dataset.say = say;
      btn.setAttribute("aria-label", `${say}, ${i.title}`);
      btn.onclick = () => button === btn && audio && !audio.paused ? audio.pause() : start(i, t, btn);
      return el("li", {},
        i.pic ? el("img", {src: i.pic, alt: ""}) : el("span", {className: "blank"}),
        el("div", {}, ...(a ? [el("p", {lang: i.la, dir: "auto"}, ...marked(a, ts))] : []), ...(b ? [el("p", {lang: i.lb, dir: "auto", className: a ? "tr" : ""}, ...marked(b, ts))] : []), ...(i.say ? [el("p", {className: "tr", textContent: i.say})] : [])),
        el("div", {className: "from"}, btn, el("a", {href: `${i.u}#t=${t}`, textContent: i.title})));
    }));
    if (spoken.length > LIMIT) list.append(el("li", {}, el("p", {textContent: `And ${spoken.length - LIMIT} more. Add another word to narrow it down.`})));
    heard.hidden = !spoken.length;
    for (const i of items) tiles.get(i.id).hidden = !kept.has(i);
    $("#found").hidden = !kept.size;
    const n = kept.size, s = spoken.length;
    $("#count").textContent = !n ? "Nothing found. Try one shorter word, or clear the choices." : `${n} item${n > 1 ? "s" : ""}` + (s ? `, and ${s} moment${s > 1 ? "s" : ""} in the recordings` : "");
    const p = new URLSearchParams(); if (q.value.trim()) p.set("q", q.value.trim()); want.forEach(([k, v]) => p.set(k, v));
    try { history.replaceState(null, "", p.size ? "?" + p : location.pathname); } catch {} // some browsers refuse this for files opened from a disk
  };
  const p = new URLSearchParams(location.search);
  q.value = p.get("q") || "";
  picks.forEach(s => { s.value = p.get(s.name) || ""; if (s.selectedIndex < 0) s.value = ""; s.onchange = run; });
  let wait; q.oninput = () => { clearTimeout(wait); wait = setTimeout(run, 150); };
  form.onsubmit = ev => { ev.preventDefault(); clearTimeout(wait); run(); };
  $("#clear").onclick = () => { q.value = ""; picks.forEach(s => s.value = ""); run(); q.focus(); };
  run();
}
})();
