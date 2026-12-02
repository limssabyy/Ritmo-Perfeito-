'use strict';
/* RITMO PERFEITO — áudio, regras do jogo e interface. JavaScript puro, sem dependências. */
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

/* ---------- Constantes e armazenamento ---------- */
const PASTA = new URL('./', location.href).pathname;           // separa os dados de cópias em outras pastas
const CH = 'ritmo-perfeito:' + PASTA + ':';
const lerLS = (k, pad) => { try { const v = localStorage.getItem(CH + k); return v === null ? pad : JSON.parse(v); } catch { return pad; } };
const gravarLS = (k, v) => { try { localStorage.setItem(CH + k, JSON.stringify(v)); return true; } catch (e) { console.error(e); return false; } };

const CORES = ['#ff3d8b', '#2ee6d6', '#ffc542', '#8a5cff'];     // uma cor por coluna
const TECLAS = ['d', 'f', 'j', 'k'];
const PONTOS = { perfect: 100, great: 70, good: 40, miss: 0 };
const JAN = { perfect: .045, great: .09, good: .14 };           // janelas de acerto em segundos
const FOLGA = { facil: 1.25, medio: 1, dificil: .95 };          // multiplicador das janelas por dificuldade
const NOMES = { facil: 'Fácil', medio: 'Médio', dificil: 'Difícil' };
const COR_JULG = { perfect: '#ffc542', great: '#2ee6d6', good: '#b99cff', miss: '#ff8a9a' };

const cfg = Object.assign({ dif: 'medio', sfx: true, vol: .6, musica: null }, lerLS('cfg', {}));
const salvarCfg = () => gravarLS('cfg', cfg);

/* ---------- Aviso de erro na tela (ajuda a diagnosticar problemas no aparelho do jogador) ---------- */
function diag(msg) { const d = $('#diag'); d.textContent = 'Erro: ' + msg; d.hidden = false; setTimeout(() => { d.hidden = true; }, 12000); }
addEventListener('error', (e) => diag(e.message + ' (app.js:' + e.lineno + ')'));
addEventListener('unhandledrejection', (e) => diag(String(e.reason && e.reason.message || e.reason)));

/* ---------- Navegação entre telas ---------- */
let tela = 'inicio';
function ir(nome) {
  if (tela === 'jogo' && nome !== 'jogo') encerrarPartida();
  pararPrevia();
  $$('.tela').forEach((t) => t.classList.toggle('ativa', t.id === 't-' + nome));
  tela = nome;
  if (nome === 'recordes') mostrarRecordes();
  if (nome === 'jogo') ajustarCanvas();
}
$$('[data-ir]').forEach((b) => b.addEventListener('click', () => ir(b.dataset.ir)));

/* ---------- Sons (Web Audio API): acertos e metrônomo ---------- */
let ac;
function ctxAudio() {
  if (!ac) { const C = window.AudioContext || window.webkitAudioContext; if (C) ac = new C(); }
  if (ac && ac.state === 'suspended') ac.resume();
  return ac;
}
function bip(freq, dur, tipo, vol, forcar) {
  if (!cfg.sfx && !forcar) return;
  const a = ctxAudio(); if (!a) return;
  const o = a.createOscillator(), gn = a.createGain(), t = a.currentTime;
  o.type = tipo; o.frequency.value = freq;
  gn.gain.setValueAtTime(Math.max(.0002, cfg.vol * .4 * vol), t);
  gn.gain.exponentialRampToValueAtTime(.0001, t + dur);
  o.connect(gn).connect(a.destination); o.start(t); o.stop(t + dur);
}
const sfx = (tp) => tp === 'perfect' ? bip(988, .09, 'triangle', 1) : tp === 'great' ? bip(740, .08, 'triangle', 1)
  : tp === 'good' ? bip(554, .07, 'triangle', 1) : bip(120, .14, 'sawtooth', .8);
const clique = (forte) => bip(forte ? 1500 : 1100, .03, 'square', .5, true);
// navegadores só liberam o áudio depois de um gesto do usuário
['pointerdown', 'keydown'].forEach((ev) => addEventListener(ev, () => ctxAudio(), { once: true }));

/* ---------- Músicas do jogo (pasta musicas/, dados em musicas.js) ---------- */
const audio = new Audio();
audio.preload = 'auto';
let musica = null;                                              // item escolhido de MUSICAS
const fmt = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
function mostrarErro(msg) { const e = $('#erro'); e.textContent = msg; e.hidden = !msg; }
function montarLista() {
  const box = $('#lista-musicas');
  MUSICAS.forEach((m) => {
    const b = el('button', 'musica'); b.type = 'button'; b.dataset.id = m.id; b.setAttribute('aria-pressed', 'false');
    b.append(el('b', '', m.titulo), el('span', 'ajuda', m.artista + ' · ' + fmt(m.dur)));
    b.addEventListener('click', () => escolher(m));
    box.append(b);
  });
}
// Pela internet, a música é baixada inteira e tocada a partir da memória (blob): funciona em qualquer servidor
// e deixa claro quando o arquivo não existe. Abrindo direto do arquivo (file://), o navegador lê a pasta normalmente.
async function obterAudio(m) {
  if (location.protocol === 'file:') return m.arquivo;
  const r = await fetch(m.arquivo, { cache: 'no-cache' });
  if (!r.ok) throw new Error('o servidor respondeu ' + r.status + ' para ' + m.arquivo);
  if (/text\/html/i.test(r.headers.get('content-type') || '')) throw new Error('o arquivo ' + m.arquivo + ' não foi encontrado no servidor');
  return URL.createObjectURL(new Blob([await r.arrayBuffer()], { type: 'audio/mpeg' }));
}
let urlAtual = null, tokenMusica = 0;
function mostrarStatus(msg) { const s = $('#status-musica'); s.textContent = msg; s.hidden = !msg; }
async function escolher(m) {
  pararPrevia(); mostrarErro(''); musica = null;
  const meu = ++tokenMusica;
  $$('.musica').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.id === m.id)));
  $('#iniciar').disabled = true; $('#previa').disabled = true; mostrarStatus('Carregando a música…');
  let url;
  try {
    url = await obterAudio(m);
    if (meu !== tokenMusica) { if (url.startsWith('blob:')) URL.revokeObjectURL(url); return; }
    await new Promise((ok, falha) => {
      const fim = () => { audio.removeEventListener('loadedmetadata', v); audio.removeEventListener('error', e); };
      const v = () => { fim(); ok(); }, e = () => { fim(); falha(new Error('o navegador não conseguiu abrir o arquivo de áudio')); };
      audio.addEventListener('loadedmetadata', v); audio.addEventListener('error', e);
      audio.src = url; audio.load();
    });
  } catch (err) {
    if (url && url.startsWith('blob:')) URL.revokeObjectURL(url);
    if (meu === tokenMusica) { mostrarStatus(''); mostrarErro('Não foi possível carregar "' + m.titulo + '": ' + err.message + '. Confira se a pasta "musicas" foi enviada junto com o site.'); }
    return;
  }
  if (meu !== tokenMusica) { if (url.startsWith('blob:')) URL.revokeObjectURL(url); return; }
  if (urlAtual) URL.revokeObjectURL(urlAtual);
  urlAtual = url.startsWith('blob:') ? url : null;
  musica = m; cfg.musica = m.id; salvarCfg();
  mostrarStatus(''); $('#iniciar').disabled = false; $('#previa').disabled = false;
}

/* ---------- Relógio de sincronização e laço de animação ---------- */
// O tempo vem do áudio (currentTime), suavizado com performance.now() entre as atualizações do navegador.
let ref = { t: 0, p: 0 };
const resincronizar = () => { ref = { t: audio.currentTime, p: performance.now() }; };
audio.addEventListener('playing', resincronizar);
audio.addEventListener('seeked', resincronizar);
function agora() {
  const t = audio.currentTime;
  if (audio.paused) return t;
  const p = performance.now();
  if (t !== ref.t) { ref.t = t; ref.p = p; }
  return ref.t + (p - ref.p) / 1000 * audio.playbackRate;
}
// Existe um único requestAnimationFrame: iniciarLoop sempre cancela o anterior.
let raf = 0, modo = null;
function loop() { raf = requestAnimationFrame(loop); if (modo === 'jogo') quadro(); }
function iniciarLoop(m) { pararLoop(); modo = m; raf = requestAnimationFrame(loop); }
function pararLoop() { cancelAnimationFrame(raf); raf = 0; modo = null; }

/* Prévia: toca um trecho da música escolhida */
let previa = false;
function alternarPrevia() {
  if (previa) { pararPrevia(); return; }
  if (!musica) return;
  audio.currentTime = Math.floor(musica.dur * .2);
  audio.play().then(() => { previa = true; $('#previa').textContent = 'Parar prévia'; })
    .catch(() => mostrarErro('Não foi possível tocar a prévia. Toque no botão de novo.'));
}
function pararPrevia() {
  if (!previa) return;
  previa = false; audio.pause(); $('#previa').textContent = 'Ouvir prévia';
}
$('#previa').addEventListener('click', alternarPrevia);
$$('[name=dif]').forEach((r) => r.addEventListener('change', () => { cfg.dif = r.value; salvarCfg(); }));

/* ---------- Geração das notas (regras do jogo, sem acesso à tela) ---------- */
// Os instantes vêm da análise da própria música (musicas.js). As colunas são sorteadas a cada partida,
// em trechos de 3 a 8 notas com um padrão aleatório: sorteio livre, escada, vai-e-volta, repetição ou salto.
function gerarNotas(m, dif) {
  const notas = [], R = Math.random, PADROES = ['aleatorio', 'escada', 'vai-volta', 'repete', 'salto'];
  let l = Math.floor(R() * 4), dir = 1, padrao = 'aleatorio', resta = 0, anterior = -9;
  m.notas[dif].forEach((t) => {
    if (resta <= 0) { padrao = PADROES[Math.floor(R() * PADROES.length)]; resta = 3 + Math.floor(R() * 6); dir = R() < .5 ? 1 : -1; }
    resta--;
    if (padrao === 'aleatorio') { const n = Math.floor(R() * 4); l = n === l && R() < .8 ? (n + 1 + Math.floor(R() * 3)) % 4 : n; }
    else if (padrao === 'escada') l = (l + dir + 4) % 4;
    else if (padrao === 'vai-volta') { if (l + dir < 0 || l + dir > 3) dir = -dir; l += dir; }
    else if (padrao === 'salto') l = (l + 2) % 4;                // 'repete' mantém a coluna
    notas.push({ t, l, ok: false, perd: false });
    if (dif === 'dificil' && t - anterior >= .25 && R() < .12) {   // acorde: duas colunas ao mesmo tempo
      notas.push({ t, l: (l + 1 + Math.floor(R() * 3)) % 4, ok: false, perd: false });
    }
    anterior = t;
  });
  return notas;
}

/* ---------- Estado e regras da partida ---------- */
let g = null, estado = 'parado', tokenJogo = 0, timerContagem = 0;
let cv, cx, W = 300, H = 400, dpr = 1;

function iniciar() {
  if (!musica) return;
  encerrarPartida();
  const notas = gerarNotas(musica, cfg.dif);
  g = { notas, filas: [[], [], [], []], ptr: [0, 0, 0, 0], ini: 0, pontos: 0, combo: 0, maxCombo: 0,
    cont: { perfect: 0, great: 0, good: 0, miss: 0 }, julg: 0, strays: 0, press: [0, 0, 0, 0],
    part: [], pop: null, folga: FOLGA[cfg.dif], aprox: 2.2, ultimo: performance.now() };
  notas.forEach((n) => g.filas[n.l].push(n));
  ir('jogo'); atualizarHud();
  requestAnimationFrame(ajustarCanvas);                           // mede de novo depois que o layout assentou
  audio.currentTime = 0; resincronizar();
  estado = 'contagem'; iniciarLoop('jogo');
  const meu = ++tokenJogo;
  // Navegadores (Safari, iPhone) só liberam o som dentro do toque do jogador, e a música só começa depois da contagem.
  // Por isso a reprodução é "destravada" aqui, no clique, com o áudio mudo, e logo pausada.
  audio.muted = true;
  audio.play().then(() => { if (meu === tokenJogo) { audio.pause(); audio.currentTime = 0; resincronizar(); } audio.muted = false; })
    .catch(() => { audio.muted = false; });
  contar(3, meu);
}
function contar(n, meu) {
  if (meu !== tokenJogo) return;
  const el = $('#contagem');
  if (n > 0) { el.hidden = false; el.textContent = n; timerContagem = setTimeout(() => contar(n - 1, meu), 800); return; }
  el.hidden = true;
  audio.muted = false;
  audio.play().then(() => { if (meu === tokenJogo) estado = 'jogando'; })
    .catch((err) => { if (meu !== tokenJogo) return; ir('selecao'); mostrarErro('Não foi possível iniciar a música (' + (err && err.name) + '). Toque em Iniciar jogo de novo.'); });
}
function encerrarPartida() {                                      // usado ao sair, reiniciar ou trocar de tela
  tokenJogo++; clearTimeout(timerContagem);
  audio.pause(); pararLoop(); estado = 'parado';
  $('#contagem').hidden = true; $('#pausa').hidden = true;
}
function alternarPausa() {
  if (estado === 'jogando') { estado = 'pausado'; audio.pause(); $('#pausa').hidden = false; $('#continuar').focus(); }
  else if (estado === 'pausado') { $('#pausa').hidden = true; audio.play().then(() => { estado = 'jogando'; }); }
}
$('#pausar').addEventListener('click', alternarPausa);
$('#continuar').addEventListener('click', alternarPausa);
// Recomeçar passa pela tela de seleção (some e reaparece), igual a sair e iniciar de novo: o layout é remontado do zero.
$('#reiniciar').addEventListener('click', () => { ir('selecao'); iniciar(); });
$('#sair').addEventListener('click', () => ir('selecao'));
$('#iniciar').addEventListener('click', iniciar);
$('#de-novo').addEventListener('click', iniciar);
document.addEventListener('visibilitychange', () => { if (document.hidden && estado === 'jogando') alternarPausa(); });
audio.addEventListener('error', () => {
  const msg = 'Não foi possível tocar a música. Confira se a pasta "musicas" está junto do index.html.';
  if (estado === 'jogando' || estado === 'pausado' || estado === 'contagem') { ir('selecao'); mostrarErro(msg); }
  else if (musica && tela === 'selecao') mostrarErro(msg);
});

function julgar(l) {                                              // jogador apertou a coluna l
  const t = agora(), n = g.filas[l][g.ptr[l]];
  if (n && Math.abs(t - n.t) <= JAN.good * g.folga) {
    const d = Math.abs(t - n.t) / g.folga;
    n.ok = true; g.ptr[l]++;
    registrar(d <= JAN.perfect ? 'perfect' : d <= JAN.great ? 'great' : 'good', l, false);
  } else registrar('miss', l, true);                              // toque fora do tempo
}
function registrar(tipo, l, avulso) {
  g.cont[tipo]++; g.pontos += PONTOS[tipo];
  if (avulso) g.strays++; else g.julg++;
  if (tipo === 'miss') g.combo = 0; else g.maxCombo = Math.max(g.maxCombo, ++g.combo);
  g.pop = { tipo, t0: performance.now() };
  if (tipo !== 'miss') explodir(l, tipo);
  sfx(tipo); atualizarHud(true);
}
const precisao = () => { const d = g.julg + g.strays; return d ? g.pontos / (d * 100) * 100 : 100; };
function atualizarHud(pulsar) {
  $('#pontos').textContent = g.pontos; $('#combo').textContent = g.combo; $('#prec').textContent = Math.round(precisao()) + '%';
  if (pulsar && g.combo && $('#combo').animate) $('#combo').animate([{ transform: 'scale(1.3)' }, { transform: 'scale(1)' }], { duration: 140 });
}
function quadro() {                                               // chamado a cada requestAnimationFrame
  const t = agora();
  if (estado === 'jogando') {
    const lim = JAN.good * g.folga;
    for (let l = 0; l < 4; l++) {                                 // notas que passaram da janela viram MISS
      let n;
      while ((n = g.filas[l][g.ptr[l]]) && n.t < t - lim) { n.perd = true; g.ptr[l]++; registrar('miss', l, false); }
    }
  }
  desenhar(t);
  if (estado === 'jogando' && (audio.ended || t >= musica.dur - .02)) finalizar();
}
function finalizar() {
  estado = 'fim'; pararLoop(); audio.pause();
  for (let l = 0; l < 4; l++) while (g.filas[l][g.ptr[l]]) { g.ptr[l]++; g.cont.miss++; g.julg++; }
  const prec = precisao(), rank = prec >= 95 ? 'S' : prec >= 85 ? 'A' : prec >= 70 ? 'B' : prec >= 50 ? 'C' : 'D';
  const novo = guardarRecorde({ musica: musica.titulo, dif: cfg.dif, pontos: g.pontos, prec: Math.round(prec * 10) / 10, rank, data: Date.now() });
  ir('resultados');
  const r = (id, v) => { $('#r-' + id).textContent = v; };
  $('#r-musica').textContent = musica.titulo + ' · ' + NOMES[cfg.dif];
  const el = $('#r-rank'); el.textContent = rank; el.style.color = el.style.borderColor = rank === 'S' ? '#ffc542' : rank === 'A' ? '#2ee6d6' : rank === 'B' ? '#8a5cff' : '#ff3d8b';
  $('#r-novo').hidden = !novo;
  r('pontos', g.pontos); r('prec', prec.toFixed(1) + '%'); r('combo', g.maxCombo);
  r('ae', (g.cont.perfect + g.cont.great + g.cont.good) + ' / ' + g.cont.miss);
  ['perfect', 'great', 'good', 'miss'].forEach((k) => r(k, g.cont[k]));
}
audio.addEventListener('ended', () => { if (estado === 'jogando') finalizar(); else pararPrevia(); });

/* ---------- Entrada: teclado e toque ---------- */
function pressionar(l) {
  if (estado !== 'jogando') return;
  g.press[l] = performance.now(); julgar(l);
}
addEventListener('keydown', (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (tela === 'jogo') {
    let l = TECLAS.indexOf(k);
    if (l < 0) l = ['KeyD', 'KeyF', 'KeyJ', 'KeyK'].indexOf(e.code);   // funciona mesmo em outros layouts de teclado
    if (l >= 0) { e.preventDefault(); pressionar(l); }
    else if (k === 'escape' || k === 'p') alternarPausa();
  }
});
$$('#pad button').forEach((b) => {
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); pressionar(Number(b.dataset.l)); });
  b.addEventListener('contextmenu', (e) => e.preventDefault());
});

/* ---------- Desenho da partida (canvas) ---------- */
function ajustarCanvas() {
  cv = cv || $('#cv'); cx = cx || cv.getContext('2d');
  const r = cv.getBoundingClientRect(); if (!r.width) return;
  dpr = Math.min(devicePixelRatio || 1, 2);
  cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
  cx.setTransform(dpr, 0, 0, dpr, 0, 0); W = r.width; H = r.height;
  if (g && modo !== 'jogo') desenhar(agora());
}
addEventListener('resize', () => { if (tela === 'jogo') ajustarCanvas(); });
addEventListener('orientationchange', () => setTimeout(() => { if (tela === 'jogo') ajustarCanvas(); }, 200));

function explodir(l, tipo) {                                      // partículas no ponto de acerto
  const x = (l + .5) * W / 4, y = H * .84, n = tipo === 'perfect' ? 14 : 8;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = 80 + Math.random() * 180;
    g.part.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 120, vida: .5, cor: CORES[l] });
  }
}
function retang(x, y, w, h, r) { cx.beginPath(); if (cx.roundRect) cx.roundRect(x, y, w, h, r); else cx.rect(x, y, w, h); cx.fill(); }

function desenhar(t) {
  const agoraMs = performance.now(), dt = Math.min(.05, (agoraMs - g.ultimo) / 1000); g.ultimo = agoraMs;
  const lw = W / 4, hy = H * .84;
  const pulso = g.pop && g.pop.tipo !== 'miss' ? Math.max(0, 1 - (agoraMs - g.pop.t0) / 150) : 0;   // brilho da linha a cada acerto
  cx.clearRect(0, 0, W, H);
  for (let l = 0; l < 4; l++) {                                   // colunas
    const pr = Math.max(0, 1 - (agoraMs - g.press[l]) / 180);
    cx.globalAlpha = .07 + pr * .28; cx.fillStyle = CORES[l]; cx.fillRect(l * lw, 0, lw, H);
    cx.globalAlpha = .25; cx.fillStyle = '#fff'; if (l) cx.fillRect(l * lw - .5, 0, 1, H);
  }
  cx.globalAlpha = .45 + pulso * .55; cx.fillStyle = '#fff'; cx.fillRect(0, hy - 2, W, 4 + pulso * 3);
  for (let l = 0; l < 4; l++) {                                   // alvos
    const pr = Math.max(0, 1 - (agoraMs - g.press[l]) / 180);
    cx.globalAlpha = .9; cx.strokeStyle = CORES[l]; cx.lineWidth = 3;
    cx.beginPath(); cx.arc((l + .5) * lw, hy, lw * .3 + pr * 4, 0, 7); cx.stroke();
    if (pr) { cx.globalAlpha = pr * .5; cx.fillStyle = CORES[l]; cx.fill(); }
  }
  const { notas } = g, nw = lw * .72, nh = Math.max(16, H * .045);
  while (g.ini < notas.length && notas[g.ini].t < t - .5) g.ini++;
  for (let i = g.ini; i < notas.length && notas[i].t - t < g.aprox; i++) {
    const n = notas[i]; if (n.ok) continue;
    const y = hy * (1 - (n.t - t) / g.aprox), x = (n.l + .5) * lw - nw / 2;
    cx.globalAlpha = n.perd ? .25 : 1; cx.fillStyle = CORES[n.l]; retang(x, y - nh / 2, nw, nh, 8);
    cx.globalAlpha = (n.perd ? .25 : 1) * .35; cx.fillStyle = '#fff'; retang(x + 4, y - nh / 2 + 3, nw - 8, nh / 3, 4);
  }
  g.part = g.part.filter((p) => (p.vida -= dt) > 0);
  g.part.forEach((p) => { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 600 * dt; cx.globalAlpha = Math.min(1, p.vida * 2.5); cx.fillStyle = p.cor; cx.fillRect(p.x - 3, p.y - 3, 6, 6); });
  if (g.pop) {                                                    // PERFECT / GREAT / GOOD / MISS
    const idade = (agoraMs - g.pop.t0) / 1000;
    if (idade < .6) {
      cx.globalAlpha = 1 - idade / .6; cx.fillStyle = COR_JULG[g.pop.tipo]; cx.textAlign = 'center';
      cx.font = '900 italic ' + Math.round(Math.min(34, W / 9) * (1 + Math.max(0, .1 - idade) * 3)) + 'px "Avenir Next","Trebuchet MS",sans-serif';
      cx.fillText(g.pop.tipo.toUpperCase(), W / 2, hy - lw * .8 - idade * 24);
    }
  }
  cx.globalAlpha = 1;
}

/* ---------- Recordes (localStorage) ---------- */
function guardarRecorde(r) {
  const todos = [...lerLS('recordes', []), r].sort((a, b) => b.pontos - a.pontos), cont = {};
  const mantidos = todos.filter((x) => { const k = x.musica + '|' + x.dif; cont[k] = (cont[k] || 0) + 1; return cont[k] <= 5; });  // 5 melhores por música e dificuldade
  gravarLS('recordes', mantidos);
  return mantidos.find((x) => x.musica === r.musica && x.dif === r.dif) === r;
}
function el(tag, cls, txt) { const e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; return e; }
function mostrarRecordes() {
  const box = $('#lista-recordes'); box.replaceChildren();
  const lista = lerLS('recordes', []);
  if (!lista.length) { box.append(el('p', 'ajuda', 'Nenhum recorde ainda. Termine uma música para aparecer aqui.')); return; }
  const musicas = [...new Set(lista.map((x) => x.musica))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  musicas.forEach((m) => {
    const p = el('div', 'painel'); p.append(el('h3', 'rec-musica', m));
    ['facil', 'medio', 'dificil'].forEach((d) => {
      const itens = lista.filter((x) => x.musica === m && x.dif === d).sort((a, b) => b.pontos - a.pontos);
      if (!itens.length) return;
      p.append(el('p', 'rec-dif', NOMES[d]));
      itens.forEach((x, i) => {
        const li = el('div', 'rec-linha');
        li.append(el('b', '', (i + 1) + '. ' + x.pontos + ' pts'), el('span', '', x.prec + '%'), el('b', '', x.rank), el('span', 'ajuda', new Date(x.data).toLocaleDateString('pt-BR')));
        p.append(li);
      });
    });
    box.append(p);
  });
}

/* ---------- Configurações ---------- */
$('#c-sfx').addEventListener('change', (e) => { cfg.sfx = e.target.checked; salvarCfg(); });
$('#c-vol').addEventListener('input', (e) => { cfg.vol = Number(e.target.value); salvarCfg(); });
$('#c-vol').addEventListener('change', () => bip(988, .09, 'triangle', 1));
$('#c-limpar').addEventListener('click', () => {
  if (!confirm('Apagar todos os recordes deste aparelho?')) return;
  gravarLS('recordes', []); $('#c-msg').textContent = 'Recordes apagados.';
});

/* ---------- Instalação e Service Worker ---------- */
let evInstalar;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); evInstalar = e; $('#instalar').hidden = false; });
$('#instalar').addEventListener('click', async () => {
  if (!evInstalar) return;
  evInstalar.prompt(); await evInstalar.userChoice; evInstalar = null; $('#instalar').hidden = true;
});
const disp = $('#disponibilidade');
function mostrarControle() {
  const c = navigator.serviceWorker.controller;
  disp.textContent = c && c.scriptURL === new URL('./sw.js', location.href).href
    ? 'Pronto para jogar sem internet.' : 'Preparando o modo offline. Se precisar, recarregue com rede.';
}
if (location.protocol === 'file:') disp.textContent = 'Aberto direto do arquivo: tudo funciona sem internet.';
else if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('controllerchange', mostrarControle);
  navigator.serviceWorker.register('./sw.js').then(() => navigator.serviceWorker.ready).then(mostrarControle)
    .catch((e) => { disp.textContent = 'Não foi possível preparar o offline. Abra por HTTPS ou localhost.'; console.error(e); });
} else disp.textContent = 'Este navegador não oferece o modo offline.';

/* ---------- Estado inicial da interface ---------- */
montarLista();
$$('[name=dif]').forEach((r) => { r.checked = r.value === cfg.dif; });
$('#c-sfx').checked = cfg.sfx; $('#c-vol').value = cfg.vol;
if (cfg.musica) { const m = MUSICAS.find((x) => x.id === cfg.musica); if (m) escolher(m); }
