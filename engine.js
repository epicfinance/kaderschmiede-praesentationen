/* Kaderschmiede-Präsentationen: Folien, Klick-Schritte, Countdowns mit Ton, Notizen, Referentenansicht.
   Eine Folie = <section> in #stage. Schritte: data-step="1", "2" … Countdown: <div class="timer [mini]"
   data-total="600" data-split="420" data-rounds="3" data-phases="Gespräch|Feedback"></div>.
   data-split darf mehrere Checkpoints haben ("240,600,1020"); Elemente mit data-phase="0", "1" … auf der Folie
   werden dann als aktuell (.jetzt) oder erledigt (.vorbei) markiert.
   Countdown-Runden starten nach den normalen Schritten der Folie, je Klick eine Runde.
   Ansichten über ?ansicht=: einzeln (Standard), referent (Steuerung mit Vorschau und Notizen), publikum (nur Folie).
   Fenster derselben Präsentation halten sich über BroadcastChannel synchron. */
(function(){
  const params = new URLSearchParams(location.search);
  let role = params.get("ansicht") || "einzeln";
  const chan = "BroadcastChannel" in window ? new BroadcastChannel("praes:" + location.pathname) : null;
  const mainStage = document.getElementById("stage");
  const TEMPLATE = mainStage.innerHTML;
  const fmt = s => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };

  const splitsOf = el => String(el.dataset.split || "").split(",").map(Number).filter(x => x > 0);
  const ENDE = 99;
  /* ---------- Deck vorbereiten (Haupt-Bühne und Vorschau) ---------- */
  function prepare(stage){
    const slides = [...stage.querySelectorAll(":scope > section")];
    slides.forEach(s => s.classList.add("slide"));
    slides.forEach(sl => sl.querySelectorAll(".timer").forEach(el => {
      const total = Number(el.dataset.total), sp = splitsOf(el), min = Math.round(total / 60);
      const ticks = min <= 15 ? Array.from({length: min + 1}, (_, i) => i === min ? `${i} Min` : String(i)) : ["0", `${min} Min`];
      const skala = sp.length > 1
        ? `<div class="skala abs">${[0, ...sp, total].map((t, i, a) => `<span style="left:${t / total * 100}%">${i === a.length - 1 ? `${Math.round(t / 60)} Min` : Math.round(t / 60)}</span>`).join("")}</div>`
        : `<div class="skala">${ticks.map(t => `<span>${t}</span>`).join("")}</div>`;
      el.innerHTML = `<div class="uhr warte"></div><div class="tinfo"><p class="phase"></p>
        <div class="spur"><div class="lauf"></div>${sp.map(x => `<div class="trenner" style="left:${x / total * 100}%"></div>`).join("")}</div>
        ${el.classList.contains("mini") ? "" : skala}</div>`;
    }));
    return {stage, slides};
  }
  const main = prepare(mainStage);
  const N = main.slides.length;
  const reveals = sl => Math.max(0, ...[...sl.querySelectorAll("[data-step]")].map(e => Number(e.dataset.step)));
  const timerOf = sl => sl.querySelector(".timer");
  const rounds = t => Number(t.dataset.rounds || 1);
  const maxStep = i => { const sl = main.slides[i]; return reveals(sl) + (timerOf(sl) ? rounds(timerOf(sl)) : 0); };

  /* ---------- Zustand ---------- */
  let state = {cur: 0, step: 0, ende: false, timer: null}; // timer: {round, started, paused} in Date.now()-ms
  let audienceSeen = 0;

  function timerFor(cur, step){
    const sl = main.slides[cur], el = timerOf(sl);
    if (!el) return null;
    const r = step - reveals(sl);
    return r >= 1 ? {round: r, started: Date.now(), paused: null} : null;
  }
  function setPos(cur, step, ende){
    state = {cur, step, ende: !!ende, timer: ende ? null : timerFor(cur, step)};
    commit();
  }
  function next(){
    if (state.ende) return;
    if (state.step < maxStep(state.cur)) setPos(state.cur, state.step + 1);
    else if (state.cur < N - 1) setPos(state.cur + 1, 0);
    else setPos(state.cur, state.step, true);
  }
  function prev(){
    if (state.ende) setPos(state.cur, state.step);
    else if (state.step > 0) setPos(state.cur, state.step - 1);
    else if (state.cur > 0) setPos(state.cur - 1, 0);
  }
  function go(i){ setPos(Math.max(0, Math.min(N - 1, i)), 0); }
  function togglePause(){
    const t = state.timer; if (!t) return;
    if (t.paused){ t.started += Date.now() - t.paused; t.paused = null; } else t.paused = Date.now();
    commit();
  }
  function restart(){ if (state.timer) setPos(state.cur, state.step); }

  function commit(){
    render();
    if (chan) chan.postMessage({type: "state", state});
    try { history.replaceState(null, "", location.search + "#" + (state.cur + 1)); } catch {}
  }
  if (chan) chan.onmessage = e => {
    const d = e.data || {};
    if (d.type === "state"){ state = d.state; render(); }
    if (d.type === "hallo"){
      if (d.role === "publikum") audienceSeen = Date.now();
      if (!d.still && role !== "publikum") chan.postMessage({type: "state", state});
    }
  };

  /* ---------- Darstellung ---------- */
  function show(deck, cur, step){
    deck.slides.forEach((s, i) => s.classList.toggle("active", i === cur));
    deck.slides[cur].querySelectorAll("[data-step]").forEach(e => e.classList.toggle("on", Number(e.dataset.step) <= step));
  }
  function idleText(el, round){
    const m = Number(el.dataset.total) / 60, mt = Number.isInteger(m) ? `${m} Minuten` : fmt(Number(el.dataset.total));
    return rounds(el) > 1 ? `Klick startet Runde ${round}` : `Klick startet ${mt}`;
  }
  /* Countdown einer Folie zeichnen; gibt die Phase zurück (0, 1, 2 … laufende Phase, ENDE vorbei, -1 wartet) */
  function markPhases(sl, k){
    sl.querySelectorAll("[data-phase]").forEach(e => { const n = Number(e.dataset.phase); e.classList.toggle("jetzt", k !== -1 && k !== ENDE && n === k); e.classList.toggle("vorbei", k !== -1 && (k === ENDE || n < k)); });
  }
  function paintTimer(deck, cur, step, t, idleRound){
    const sl = deck.slides[cur], el = timerOf(sl);
    if (!el) return -1;
    const total = Number(el.dataset.total), sp = splitsOf(el), rs = rounds(el);
    const uhr = el.querySelector(".uhr"), ph = el.querySelector(".phase"), lauf = el.querySelector(".lauf");
    if (!t){
      const done = step - reveals(sl);
      uhr.textContent = fmt(total); uhr.classList.add("warte"); lauf.style.width = "0";
      ph.className = "phase"; ph.textContent = idleText(el, idleRound || Math.max(1, done + 1));
      markPhases(sl, -1);
      return -1;
    }
    const now = t.paused || Date.now(), elapsed = (now - t.started) / 1000, left = total - elapsed;
    const phase = left <= 0 ? ENDE : sp.filter(x => elapsed >= x).length;
    markPhases(sl, phase);
    uhr.classList.remove("warte");
    uhr.textContent = fmt(left);
    lauf.style.width = Math.min(100, elapsed / total * 100) + "%";
    if (phase === ENDE){
      ph.className = "phase ende";
      ph.textContent = rs > 1 ? (t.round < rs ? `Runde ${t.round} vorbei · Klick startet Runde ${t.round + 1}` : `Alle ${rs} Runden vorbei`) : "Zeit ist um";
    } else {
      const names = (el.dataset.phases || "Gespräch|Feedback").split("|");
      ph.className = "phase" + (phase % 2 === 1 ? " zwei" : "");
      const bis = sp.length > 1 && phase < sp.length ? ` · noch ${fmt(sp[phase] - elapsed)}` : "";
      ph.textContent = (rs > 1 ? `Runde ${t.round} · ` : "") + (sp.length ? (names[phase] || "") + bis : "läuft") + (t.paused ? " · Pause (P)" : "");
    }
    return phase;
  }
  const notesOf = i => { const a = main.slides[i].querySelector("aside"); return a ? a.textContent.trim() : ""; };

  function render(){
    show(main, state.cur, state.step);
    document.getElementById("ende").hidden = !state.ende || role === "referent";
    document.getElementById("pos").textContent = `${state.cur + 1} / ${N}`;
    document.getElementById("notes").textContent = notesOf(state.cur) || "Keine Notizen zu dieser Folie.";
    if (role === "referent") renderReferent();
  }

  /* ---------- Ton ---------- */
  let audio = null, lastKey = "", lastPhase = -1;
  function beep(n){
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      for (let i = 0; i < n; i++){
        const o = audio.createOscillator(), g = audio.createGain(), t0 = audio.currentTime + i * 0.35;
        o.frequency.value = 880; o.connect(g); g.connect(audio.destination);
        g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.4, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.28);
        o.start(t0); o.stop(t0 + 0.3);
      }
    } catch {}
  }
  /* Ton nur in einem Fenster: im Publikumsfenster, sonst im einzigen Fenster */
  const soundHere = () => role === "publikum" || role === "einzeln" || (role === "referent" && Date.now() - audienceSeen > 6000);

  function loop(){
    const phase = state.ende ? -1 : paintTimer(main, state.cur, state.step, state.timer);
    const key = state.timer ? `${state.cur}:${state.timer.round}:${state.timer.started}` : "";
    if (key && key === lastKey && phase > lastPhase && phase >= 1 && soundHere()) beep(phase === ENDE ? 3 : 2);
    lastKey = key; lastPhase = phase;
    if (role === "referent") tickReferent();
    requestAnimationFrame(loop);
  }

  /* ---------- Referentenansicht ---------- */
  let pv = null, preview = null, startedAt = null;
  function fitInto(stage, box){
    const r = box.getBoundingClientRect(), s = Math.min(r.width / 1920, r.height / 1080);
    stage.style.transform = `translate(-50%, -50%) scale(${s})`;
  }
  function openAudience(){
    const pq = new URLSearchParams(location.search); pq.set("ansicht", "publikum");
    const url = location.pathname + "?" + pq.toString() + "#" + (state.cur + 1);
    let w = null;
    try { w = window.open(url, "praes-publikum", "popup,width=1280,height=720"); } catch {}
    document.getElementById("pvTabLink").href = url;
    document.getElementById("pvBlock").hidden = !!w;
  }
  function becomeReferent(){
    if (pv) return;
    role = "referent";
    document.body.classList.add("referent");
    pv = document.createElement("div");
    pv.id = "pv";
    pv.innerHTML = `
      <header class="pvbar">
        <strong class="pvtitel"></strong><span class="pvpos"></span>
        <span class="pvuhr" title="Uhrzeit"></span><span class="pvlauf" title="Seit dem ersten Klick"></span>
        <span class="pvsp"></span>
        <button id="pvPrev">← Zurück</button><button id="pvNext" class="haupt">Weiter →</button>
        <button id="pvPause">Countdown Pause</button>
        <button id="pvOpen">Publikumsfenster öffnen</button>
        <a class="pvbtn" href="https://claude.ai/artifact/FeGjAKuWsG8yGc6qEozSnx" target="_self">Agenda</a>
      </header>
      <p id="pvBlock" hidden>Pop-up blockiert. Öffne die Publikumsansicht als Tab: <a id="pvTabLink" target="_blank" rel="noopener">Publikumsansicht</a>. Danach den Tab auf den Beamer ziehen und dort F für Vollbild drücken.</p>
      <div class="pvmain">
        <div class="pvbox" id="pvCur"></div>
        <div class="pvside">
          <p class="pvlbl">Als Nächstes · <span id="pvNextLbl"></span></p>
          <div class="pvbox klein" id="pvNextBox"></div>
          <p class="pvlbl">Notizen</p>
          <div id="pvNotes"></div>
        </div>
      </div>`;
    document.body.appendChild(pv);
    pv.querySelector(".pvtitel").textContent = document.title;
    const cur = pv.querySelector("#pvCur");
    cur.appendChild(mainStage);
    const ns = document.createElement("div"); ns.className = "stage"; ns.innerHTML = TEMPLATE;
    pv.querySelector("#pvNextBox").appendChild(ns);
    preview = prepare(ns);
    pv.querySelector("#pvPrev").onclick = prev;
    pv.querySelector("#pvNext").onclick = next;
    pv.querySelector("#pvPause").onclick = togglePause;
    pv.querySelector("#pvOpen").onclick = openAudience;
    cur.addEventListener("click", next);
    const refit = () => { fitInto(mainStage, cur); fitInto(ns, pv.querySelector("#pvNextBox")); };
    addEventListener("resize", refit); refit();
    try { history.replaceState(null, "", "?ansicht=referent#" + (state.cur + 1)); } catch {}
    openAudience();
    render();
  }
  function renderReferent(){
    if (!pv) return;
    pv.querySelector(".pvpos").textContent = state.ende ? "Ende" : `Folie ${state.cur + 1} / ${N} · Klick ${state.step} / ${maxStep(state.cur)}`;
    document.getElementById("pvNotes").textContent = notesOf(state.cur) || "Keine Notizen zu dieser Folie.";
    pv.querySelector("#pvPause").disabled = !state.timer;
    pv.querySelector("#pvPause").textContent = state.timer && state.timer.paused ? "Countdown weiter" : "Countdown Pause";
    const box = pv.querySelector("#pvNextBox"), lbl = document.getElementById("pvNextLbl");
    let nc = state.cur, ns = state.step + 1, txt;
    if (state.ende){ box.classList.add("leer"); lbl.textContent = "Ende der Präsentation"; return; }
    if (state.step < maxStep(state.cur)){
      const sl = main.slides[state.cur];
      txt = ns > reveals(sl) ? (rounds(timerOf(sl)) > 1 ? `Countdown Runde ${ns - reveals(sl)} startet` : "Countdown startet") : `Element ${ns} erscheint`;
    } else if (state.cur < N - 1){ nc = state.cur + 1; ns = 0; txt = `Folie ${nc + 1}`; }
    else { box.classList.add("leer"); lbl.textContent = "Ende der Präsentation"; return; }
    box.classList.remove("leer");
    lbl.textContent = txt;
    show(preview, nc, ns);
    const psl = main.slides[nc];
    paintTimer(preview, nc, ns, null, ns > reveals(psl) ? ns - reveals(psl) : null);
  }
  function tickReferent(){
    const d = new Date();
    pv.querySelector(".pvuhr").textContent = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0") + " Uhr";
    if (startedAt === null && (state.cur > 0 || state.step > 0)) startedAt = Date.now();
    pv.querySelector(".pvlauf").textContent = startedAt ? "läuft seit " + fmt((Date.now() - startedAt) / 1000) : "";
  }

  /* ---------- Bedienung ---------- */
  const toggle = id => { const n = document.getElementById(id); n.hidden = !n.hidden; };
  function full(){ try { if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {}); else document.exitFullscreen().catch(() => {}); } catch {} }
  document.addEventListener("keydown", e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key;
    if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"].includes(k)){ e.preventDefault(); next(); }
    else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(k)){ e.preventDefault(); prev(); }
    else if (k === "p" || k === "P") togglePause();
    else if (k === "r" || k === "R") restart();
    else if (k === "n" || k === "N"){ if (role !== "referent") toggle("notes"); }
    else if (k === "f" || k === "F") full();
    else if (k === "s" || k === "S"){ if (role !== "publikum") becomeReferent(); }
    else if (k === "?" || k === "h" || k === "H") toggle("help");
    else if (k === "Home") go(0);
    else if (k === "Escape") document.getElementById("help").hidden = true;
  });
  document.getElementById("viewport").addEventListener("click", next);
  document.getElementById("bNext").onclick = next;
  document.getElementById("bPrev").onclick = prev;
  document.getElementById("bNotes").onclick = () => toggle("notes");
  document.getElementById("bHelp").onclick = () => toggle("help");
  document.getElementById("help").onclick = () => toggle("help");
  document.getElementById("bFull").onclick = full;
  document.getElementById("bRef").onclick = becomeReferent;
  document.getElementById("eZurueck").onclick = e => { e.stopPropagation(); prev(); };
  document.getElementById("eVorn").onclick = e => { e.stopPropagation(); go(0); };
  document.getElementById("ende").addEventListener("click", e => e.stopPropagation());
  document.getElementById("hud").addEventListener("click", e => e.stopPropagation());

  function fitMain(){ if (role === "referent") return; const s = Math.min(innerWidth / 1920, innerHeight / 1080); mainStage.style.transform = `translate(-50%, -50%) scale(${s})`; }
  addEventListener("resize", fitMain); fitMain();

  const startAt = parseInt((location.hash || "").slice(1), 10);
  state.cur = Number.isFinite(startAt) ? Math.max(0, Math.min(N - 1, startAt - 1)) : 0;
  if (role === "publikum") document.body.classList.add("publikum");
  render();
  if (role === "referent") becomeReferent();
  if (chan) chan.postMessage({type: "hallo", role});
  if (role === "publikum" && chan) setInterval(() => chan.postMessage({type: "hallo", role, still: true}), 3000);
  requestAnimationFrame(loop);
})();
