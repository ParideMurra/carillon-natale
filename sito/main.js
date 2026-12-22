/* ==========================================================
   Carillon di Natale: "Silent Night"
   Musica di Franz Xaver Gruber, testo di Joseph Mohr, 1818.
   Versi inglesi di John Freeman Young, 1859.

   1. Spartito
   2. Utilità
   3. Stato
   4. Suono (Web Audio API, nessun file)
   5. Meccanismo a molla: un solo orologio per tutto
   6. Disegno fisso: cielo, villaggio, vetro, base
   7. Neve
   8. Augurio scritto dai fiocchi
   9. Fotogramma
   10. Chiavetta
   11. Palla da scuotere
   12. Parole e messaggi
   13. Dedica e link da regalare
   14. Avvio
   ========================================================== */
(() => {
  'use strict';

  /* ---------- 1. Spartito ----------
     6/8. Ogni nota è [altezza, durata in ottavi].
     L'altezza è in semitoni sopra il Do; l'apostrofo segna l'ottava alta. */
  const DO = 0, RE = 2, MI = 4, FA = 5, SOL = 7, LA = 9, SI = 11;
  const DO_ALTO = 12, RE_ALTO = 14, MI_ALTO = 16, FA_ALTO = 17;

  const VERSI = [
    // Silent night! Holy night!
    [[SOL, 1.5], [LA, .5], [SOL, 1], [MI, 3], [SOL, 1.5], [LA, .5], [SOL, 1], [MI, 3]],
    // All is calm, all is bright,
    [[RE_ALTO, 2], [RE_ALTO, 1], [SI, 3], [DO_ALTO, 2], [DO_ALTO, 1], [SOL, 3]],
    // Round yon virgin mother and child!
    [[LA, 2], [LA, 1], [DO_ALTO, 1.5], [SI, .5], [LA, 1], [SOL, 1.5], [LA, .5], [SOL, 1], [MI, 3]],
    // Holy Infant, so tender and mild,
    [[LA, 2], [LA, 1], [DO_ALTO, 1.5], [SI, .5], [LA, 1], [SOL, 1.5], [LA, .5], [SOL, 1], [MI, 3]],
    // Sleep in heavenly peace,
    [[RE_ALTO, 2], [RE_ALTO, 1], [FA_ALTO, 1.5], [RE_ALTO, .5], [SI, 1], [DO_ALTO, 3], [MI_ALTO, 3]],
    // Sleep in heavenly peace.
    [[DO_ALTO, 1], [SOL, 1], [MI, 1], [SOL, 1.5], [FA, .5], [RE, 1], [DO, 6]]
  ];

  // Accompagnamento, una riga per battuta: [altezza, momento in ottavi]
  const BATTUTE_BASSE = [
    [[-12, 0], [-8, 4], [-5, 5]],
    [[-12, 0], [-8, 4], [-5, 5]],
    [[-17, 0], [-10, 4], [-5, 5]],
    [[-12, 0], [-8, 4], [-5, 5]],
    [[-7, 0], [-3, 3]],
    [[-12, 0], [-8, 4], [-5, 5]],
    [[-7, 0], [-3, 3]],
    [[-12, 0], [-8, 4], [-5, 5]],
    [[-17, 0], [-10, 3]],
    [[-12, 0], [-5, 2], [-8, 3], [-5, 5]],
    [[-12, 0], [-17, 3]],
    [[-12, 0], [-5, 1], [-8, 2], [0, 3]]
  ];

  const OTTAVI_PER_GIRO = 12;                       // un giro di chiavetta = un verso
  const FINE = VERSI.length * OTTAVI_PER_GIRO;      // 72 ottavi = 6 giri
  const OTTAVI_AL_SECONDO = 2;                      // lenta: 3 secondi per battuta
  const RE5 = 587.33;                               // il Do dello spartito suona come Re5

  const melodia = [];
  let inizio = 0;
  for (const verso of VERSI) for (const [altezza, durata] of verso) {
    melodia.push({ altezza, durata, inizio });
    inizio += durata;
  }
  const bassi = BATTUTE_BASSE.flatMap((battuta, i) =>
    battuta.map(([altezza, quando]) => ({ altezza, inizio: i * 6 + quando })));

  // Le 11 altezze della melodia, dalla più grave alla più acuta: una finestra ciascuna
  const ALTEZZE = [...new Set(melodia.map(n => n.altezza))].sort((a, b) => a - b);

  /* ---------- 2. Utilità ---------- */
  const $ = s => document.querySelector(s);
  const TAU = Math.PI * 2;
  const limita = (v, min, max) => Math.min(max, Math.max(min, v));
  const mescola = (a, b, t) => a + (b - a) * t;
  const dolce = t => t * t * (3 - 2 * t);
  const caso = (min = 0, max = 1) => min + Math.random() * (max - min);

  // Numeri casuali sempre uguali: il villaggio non cambia a ogni ridisegno
  const semina = seme => () => {
    seme = (seme + 0x6D2B79F5) | 0;
    let t = Math.imul(seme ^ (seme >>> 15), 1 | seme);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const ridotto = matchMedia('(prefers-reduced-motion: reduce)');

  /* ---------- 3. Stato ---------- */
  const elementi = {
    scena: $('.scena'), carillon: $('.carillon'), alone: $('.alone'),
    disegno: $('.disegno'), palla: $('.palla'), chiavetta: $('.chiavetta'),
    stato: $('#stato'), righe: [...document.querySelectorAll('.parole li')],
    dedica: $('.dedica'), nome: $('#nome'), aiuto: $('#aiuto'),
    audio: $('.audio'), annuncio: $('#annuncio')
  };

  // fase: attesa → carica → suona → ferma (carica finita a metà) → augurio
  let fase = 'attesa';
  let muto = false;

  /* ---------- 4. Suono ---------- */
  let audio = null;      // AudioContext, creato solo dopo un gesto
  let nodi = null;
  const orologioDiRiserva = () => performance.now() / 1000;
  const adesso = () => audio ? audio.currentTime : orologioDiRiserva();

  function sbloccaAudio() {
    if (!audio) {
      const Contesto = window.AudioContext || window.webkitAudioContext;
      if (!Contesto) return;
      // Su iPhone: suona anche con la levetta del silenzioso (c'è il pulsante apposta)
      try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* non supportato */ }
      audio = new Contesto();
      nodi = montaCatena(audio);
    }
    if (audio.state !== 'running' && !document.hidden) audio.resume().catch(() => {});
  }

  // melodia → analizzatore → volume → limitatore → uscita
  // I bassi saltano l'analizzatore, così non muovono la scena.
  function montaCatena(ctx) {
    const analizzatore = ctx.createAnalyser();
    analizzatore.fftSize = 1024;
    const volume = ctx.createGain();
    volume.gain.value = muto ? 0 : .85;
    const limitatore = ctx.createDynamicsCompressor();
    limitatore.threshold.value = -8;
    limitatore.ratio.value = 6;
    limitatore.attack.value = .003;
    limitatore.release.value = .2;
    analizzatore.connect(volume).connect(limitatore).connect(ctx.destination);

    const eco = creaEco(ctx);
    const canale = (uscita, bagnato) => {
      const ingresso = ctx.createGain();
      const riverbero = ctx.createConvolver();
      const mandata = ctx.createGain();
      riverbero.buffer = eco;
      mandata.gain.value = bagnato;
      ingresso.connect(uscita);
      ingresso.connect(mandata).connect(riverbero).connect(uscita);
      return ingresso;
    };
    return {
      analizzatore, volume,
      melodia: canale(analizzatore, .32),
      bassi: canale(volume, .4),
      campioni: new Float32Array(analizzatore.fftSize)
    };
  }

  // Riverbero leggero: rumore che si spegne, un po' ovattato
  function creaEco(ctx) {
    const durata = 1.9, n = Math.floor(durata * ctx.sampleRate);
    const eco = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const dati = eco.getChannelData(c);
      let filtrato = 0;
      for (let i = 0; i < n; i++) {
        const t = i / n;
        filtrato += ((Math.random() * 2 - 1) - filtrato) * mescola(.55, .12, t);
        dati[i] = filtrato * Math.pow(1 - t, 3.2) * Math.min(1, i / 300);
      }
    }
    return eco;
  }

  // Una lamella: sinusoide più un'armonica acuta che si spegne prima.
  // Attacco immediato, poi circa 1,5 secondi per scendere a un centesimo.
  function pizzica(altezza, quando, forza, uscita, decadimento = 1.5) {
    if (!audio) return;
    const frequenza = RE5 * Math.pow(2, altezza / 12);
    const parti = [[1, forza, decadimento], [4, forza * .16, decadimento * .3]];
    for (const [multiplo, picco, tempo] of parti) {
      const osc = audio.createOscillator();
      const inviluppo = audio.createGain();
      osc.type = 'sine';
      osc.frequency.value = frequenza * multiplo;
      inviluppo.gain.setValueAtTime(0, quando);
      inviluppo.gain.linearRampToValueAtTime(picco, quando + .003);
      inviluppo.gain.setTargetAtTime(0, quando + .003, tempo / Math.log(100));
      osc.connect(inviluppo).connect(uscita);
      osc.start(quando);
      osc.stop(quando + tempo * 2);
      osc.onended = () => inviluppo.disconnect();
    }
  }

  let livello = 0;   // volume della melodia, ammorbidito, da 0 a 1
  function leggiVolume(dt) {
    let misura = 0;
    if (nodi && audio.state === 'running') {
      nodi.analizzatore.getFloatTimeDomainData(nodi.campioni);
      let somma = 0;
      for (const v of nodi.campioni) somma += v * v;
      misura = limita(Math.sqrt(somma / nodi.campioni.length) / .2, 0, 1);
    }
    const passo = ridotto.matches ? 1.1 : misura > livello ? .05 : .38;
    livello += (misura - livello) * (1 - Math.exp(-dt / passo));
  }

  /* ---------- 5. Meccanismo a molla ----------
     posizione: ottavi già suonati. carica: ottavi ancora nella molla.
     Il tempo è quello dell'audio, così parole, luci e neve restano insieme. */
  const molla = {
    posizione: 0, carica: 0, velocita: 0, tempo: 0, attiva: false,
    daAggiungere: 0,          // mezzi giri dati con un tocco o da tastiera
    prossimaNota: 0, prossimoBasso: 0
  };
  const eventi = [];          // note già programmate, da mostrare quando si sentono

  // Nell'ultimo giro la molla cede: il carillon rallenta fino a un terzo
  const andatura = carica => OTTAVI_AL_SECONDO * mescola(.32, 1, Math.pow(limita(carica / 13, 0, 1), .8));

  function avvia() {
    if (molla.attiva || molla.carica < .05) return;
    molla.attiva = true;
    molla.tempo = adesso() + .09;
    molla.velocita = andatura(molla.carica);
    cambiaFase('suona');
  }

  function programma() {
    if (!molla.attiva) return;
    const limite = adesso() + .16, dt = .004;
    while (molla.attiva && molla.tempo < limite) {
      while (melodia[molla.prossimaNota]?.inizio <= molla.posizione + 1e-6) {
        const nota = melodia[molla.prossimaNota++];
        if (nodi) pizzica(nota.altezza, molla.tempo, .3, nodi.melodia);
        eventi.push({ tempo: molla.tempo, nota, secondi: nota.durata / molla.velocita });
      }
      while (bassi[molla.prossimoBasso]?.inizio <= molla.posizione + 1e-6) {
        const basso = bassi[molla.prossimoBasso++];
        if (nodi) pizzica(basso.altezza, molla.tempo, .065, nodi.bassi, 1.9);
      }
      molla.velocita += (andatura(molla.carica) - molla.velocita) * dt / .3;
      const passo = Math.min(molla.velocita * dt, molla.carica);
      molla.posizione += passo;
      molla.carica -= passo;
      molla.tempo += dt;
      if (molla.carica < 1e-4) {
        molla.carica = 0;
        molla.attiva = false;
        molla.finita = molla.posizione > FINE - .01;
        molla.fermaA = molla.tempo;
      }
    }
  }

  // Posizione e carica nell'istante che si sente adesso
  const ritardo = () => audio?.outputLatency || 0;
  function ora() {
    const avanti = molla.attiva ? Math.max(0, molla.tempo - adesso() + ritardo()) * molla.velocita : 0;
    return { posizione: Math.max(0, molla.posizione - avanti), carica: molla.carica + avanti };
  }

  function daCapo() {
    Object.assign(molla, { posizione: 0, carica: 0, attiva: false, finita: false, daAggiungere: 0, prossimaNota: 0, prossimoBasso: 0 });
    eventi.length = 0;
  }

  // Restituisce gli ottavi davvero aggiunti: oltre la fine della canzone la molla è piena
  function carica(ottavi) {
    if (fase === 'augurio') { if (molla.attiva) return 0; daCapo(); sciogliAugurio(); }
    const spazio = FINE - molla.posizione - molla.carica;
    const aggiunti = limita(ottavi, 0, Math.max(0, spazio));
    molla.carica += aggiunti;
    if (!molla.attiva && aggiunti > 0) cambiaFase('carica');
    return aggiunti;
  }

  /* ---------- 6. Disegno fisso ----------
     Misure in raggi della palla: il centro è (0, 0), il vetro arriva a 1.
     Ogni strato si disegna una volta sola, poi si copia a ogni fotogramma. */
  const tela = elementi.disegno;
  const penna = tela.getContext('2d');
  const telaChiave = elementi.chiavetta.querySelector('canvas');
  const pennaChiave = telaChiave.getContext('2d');
  const vista = { larghezza: 0, altezza: 0, raggio: 0, cx: 0, cy: 0, densita: 1 };
  const CHIAVE = { x: 0, y: 1.21, raggio: .43 };
  const STELLA = { x: -.02, y: -.5 };
  const SALITA = .57;        // quanto scende il villaggio quando lo sguardo sale al cielo
  let strati = {};

  // Le 11 finestre, da sinistra a destra: stesse posizioni delle altezze ordinate
  const FINESTRE = [
    { x: -.735, y: .285, w: .042, h: .058 }, { x: -.635, y: .285, w: .042, h: .058 },
    { x: -.497, y: .205, w: .044, h: .064 }, { x: -.403, y: .3, w: .044, h: .064 },
    { x: -.268, y: .292, w: .04, h: .056 }, { x: -.186, y: .292, w: .04, h: .056 },
    { x: .197, y: .24, w: .048, h: .1, arco: true },
    { x: .365, y: .21, w: .044, h: .064 }, { x: .455, y: .3, w: .044, h: .064 },
    { x: .6, y: .288, w: .042, h: .058 }, { x: .7, y: .288, w: .042, h: .058 }
  ];
  const luci = FINESTRE.map(() => ({ valore: 0, tieni: 0 }));

  // Il suolo davanti alle case: più lontano (fondo = 0) o più vicino (fondo = 1)
  const suolo = (x, fondo = 0) => .385 + .02 * Math.sin(x * 3.1 + .6) + .035 * x * x + fondo * .4;

  function strato(x, y, w, h, disegna) {
    const c = document.createElement('canvas');
    const scala = vista.raggio * vista.densita;
    c.width = Math.max(1, Math.ceil(w * scala));
    c.height = Math.max(1, Math.ceil(h * scala));
    const p = c.getContext('2d');
    p.scale(scala, scala);
    p.translate(-x, -y);
    disegna(p);
    return { c, x, y, w: c.width / scala, h: c.height / scala };
  }
  const posa = (p, s) => p.drawImage(s.c, s.x, s.y, s.w, s.h);

  const lineare = (p, x0, y0, x1, y1, ...tappe) => {
    const g = p.createLinearGradient(x0, y0, x1, y1);
    for (const [dove, colore] of tappe) g.addColorStop(dove, colore);
    return g;
  };
  const radiale = (p, x, y, r0, r1, ...tappe) => {
    const g = p.createRadialGradient(x, y, r0, x, y, r1);
    for (const [dove, colore] of tappe) g.addColorStop(dove, colore);
    return g;
  };
  const cerchio = (p, x, y, r) => { p.beginPath(); p.arc(x, y, r, 0, TAU); };
  const poligono = (p, punti) => { p.beginPath(); punti.forEach(([x, y], i) => i ? p.lineTo(x, y) : p.moveTo(x, y)); p.closePath(); };

  function disegnaCielo(p) {
    p.fillStyle = lineare(p, 0, -1, 0, .5, [0, '#060b1d'], [.45, '#0d1836'], [.8, '#1c2d57'], [1, '#31456f']);
    p.fillRect(-1, -1, 2, 2);
    const r = semina(1818);
    for (let i = 0; i < 90; i++) {
      const x = r() * 2 - 1, y = -1 + r() * 1.15;
      p.fillStyle = `rgba(214,225,245,${(.12 + r() * .4) * (y > -.1 ? .4 : 1)})`;
      cerchio(p, x, y, .0016 + r() * .0028);
      p.fill();
    }
  }

  function disegnaLontano(p) {
    const r = semina(24);
    // Montagne
    const monti = [[-1.1, .3], [-.86, .02], [-.7, .1], [-.5, -.09], [-.33, .06], [-.16, .0], [.05, .14], [.28, -.02], [.42, .05], [.62, -.13], [.8, .03], [1.1, .22]];
    poligono(p, [...monti, [1.1, 1], [-1.1, 1]]);
    p.fillStyle = lineare(p, 0, -.13, 0, .34, [0, '#33476f'], [1, '#22335c']);
    p.fill();
    // Versanti verso la luna: appena più chiari, sfumano verso valle
    for (const [x, y, largo] of [[-.86, .02, .16], [-.5, -.09, .2], [-.16, 0, .15], [.28, -.02, .16], [.62, -.13, .22]]) {
      p.fillStyle = lineare(p, 0, y, 0, y + .2, [0, 'rgba(170,190,226,.26)'], [1, 'rgba(170,190,226,0)']);
      poligono(p, [[x, y], [x - largo, y + .2], [x + .035, y + .2], [x - .012, y + .11], [x + .012, y + .06]]);
      p.fill();
    }
    // Bosco
    for (let fila = 0; fila < 2; fila++) {
      p.fillStyle = fila ? '#131f3f' : '#1b2a50';
      p.beginPath();
      p.moveTo(-1.1, 1);
      for (let x = -1.1; x < 1.1;) {
        const passo = .022 + r() * .022, base = .3 + fila * .035 + .03 * Math.sin(x * 4 + fila * 2);
        const h = (.05 + r() * .075) * (1 + .5 * Math.abs(x));
        p.lineTo(x, base);
        p.lineTo(x + passo * .5, base - h);
        p.lineTo(x + passo, base);
        x += passo * .82;
      }
      p.lineTo(1.1, 1);
      p.fill();
    }
    // Foschia ai piedi del bosco
    p.fillStyle = lineare(p, 0, .12, 0, .4, [0, 'rgba(70,95,145,0)'], [1, 'rgba(92,118,168,.55)']);
    p.fillRect(-1.1, .12, 2.2, .3);
  }

  function disegnaAbete(p) {
    const r = semina(77), x0 = STELLA.x, cima = STELLA.y + .035, piede = .385;
    p.lineCap = 'round';
    // Ombra morbida dietro l'albero, lo stacca dal bosco
    p.fillStyle = lineare(p, 0, cima, 0, piede, [0, '#0a1730'], [1, '#081226']);
    p.beginPath();
    p.moveTo(x0, cima);
    p.quadraticCurveTo(x0 + .06, .02, x0 + .2, piede - .03);
    p.lineTo(x0 - .2, piede - .03);
    p.quadraticCurveTo(x0 - .06, .02, x0, cima);
    p.fill();
    const palchi = 13;
    for (let i = palchi - 1; i >= 0; i--) {
      const t = (i + 1) / palchi;
      const y = mescola(cima, piede - .055, Math.pow(t, .92));
      const mezza = .02 + .225 * Math.pow(t, .95);
      const rami = 10 + Math.round(t * 22);
      for (let k = 0; k < rami; k++) {
        const lato = (k + .5) / rami * 2 - 1 + (r() - .5) * .08;
        const punta = x0 + lato * mezza * (.88 + r() * .2);
        const scende = .028 + .05 * t * (1 - .45 * Math.abs(lato)) + r() * .012;
        const parte = x0 + lato * mezza * .22;
        const luce = .5 - lato * .5;   // la luna è a sinistra
        p.strokeStyle = `rgb(${mescola(9, 26, luce) | 0},${mescola(24, 54, luce) | 0},${mescola(38, 72, luce) | 0})`;
        p.lineWidth = .007 + .006 * t;
        p.beginPath();
        p.moveTo(parte, y - .03 * t - .008);
        p.quadraticCurveTo(mescola(parte, punta, .6), y - .012 * t, punta, y + scende);
        p.stroke();
        // Neve appoggiata sui rami
        if (r() < .62) {
          p.strokeStyle = `rgba(${mescola(120, 205, luce) | 0},${mescola(142, 220, luce) | 0},${mescola(188, 243, luce) | 0},${.3 + r() * .5})`;
          p.lineWidth = .0035 + .0045 * t;
          p.beginPath();
          p.moveTo(mescola(parte, punta, .45), mescola(y - .02 * t, y + scende, .32) - .004);
          p.lineTo(mescola(parte, punta, .93), mescola(y - .012 * t, y + scende, .84) - .004);
          p.stroke();
        }
      }
    }
    // Piccole candele accese tra i rami
    for (let i = 0; i < 15; i++) {
      const t = .16 + .8 * (i + .5) / 15, lato = Math.sin(i * 2.4) * .78;
      const x = x0 + lato * (.02 + .215 * t), y = mescola(cima, piede - .03, t);
      p.fillStyle = radiale(p, x, y, 0, .024, [0, 'rgba(255,214,150,.75)'], [.3, 'rgba(243,190,115,.24)'], [1, 'rgba(243,190,115,0)']);
      cerchio(p, x, y, .024); p.fill();
      p.fillStyle = '#ffe6bd';
      cerchio(p, x, y, .0042); p.fill();
    }
  }

  // Coltre di neve sul tetto a due falde: chiara verso la luna, in ombra dall'altra parte
  function coltre(p, [[x0, y0], [x1, y1], [x2, y2]], spessore, seme) {
    const r = semina(seme);
    const falda = (ax, ay, bx, by, chiaro, scuro) => {
      const n = 14, sopra = [], sotto = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n, x = mescola(ax, bx, t), y = mescola(ay, by, t);
        sopra.push([x, y - spessore * (.75 + .25 * Math.sin(t * Math.PI))]);
        sotto.push([x, y + spessore * (.2 + .22 * r())]);
      }
      p.beginPath();
      p.moveTo(...sopra[0]);
      for (const q of sopra) p.lineTo(...q);
      sotto.reverse();
      p.lineTo(...sotto[0]);
      for (let i = 1; i < sotto.length; i++) {
        const a = sotto[i - 1], b = sotto[i];
        p.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      }
      p.closePath();
      p.fillStyle = lineare(p, 0, Math.min(ay, by) - spessore, 0, Math.max(ay, by) + spessore, [0, chiaro], [1, scuro]);
      p.fill();
    };
    falda(x1, y1, x2, y2, '#93a6d0', '#64789f');
    falda(x0, y0, x1 + spessore * .3, y1, '#dfe8f8', '#a9badb');
  }

  function casa(p, { x, y, w, h, tetto, tipo, camino, porta, seme }) {
    const s = x - w / 2, d = x + w / 2, alto = y - h, colmo = alto - tetto, sporto = .024;
    // Ombra della casa sulla neve
    p.fillStyle = radiale(p, 0, 0, 0, 1, [0, 'rgba(18,28,62,.55)'], [1, 'rgba(18,28,62,0)']);
    p.save(); p.translate(x + .03, y + .004); p.scale(w * .8, .035); cerchio(p, 0, 0, 1); p.fill(); p.restore();
    if (camino) {
      p.fillStyle = '#1a2038';
      p.fillRect(x + camino, colmo - .012, .03, tetto + .01);
      p.fillStyle = '#c9d6ee';
      p.fillRect(x + camino - .004, colmo - .022, .038, .013);
    }
    // Muri: legno scuro, più chiaro verso la luna
    p.fillStyle = lineare(p, s, 0, d, 0, [0, '#2f3654'], [.55, '#1f2541'], [1, '#151a31']);
    if (tipo === 'fronte') poligono(p, [[s, y], [s, alto], [x, colmo], [d, alto], [d, y]]);
    else poligono(p, [[s, y], [s, alto - .01], [d, alto - .01], [d, y]]);
    p.fill();
    // Assi orizzontali e zoccolo
    p.strokeStyle = 'rgba(8,11,28,.4)';
    p.lineWidth = .0022;
    for (let q = alto + .012; q < y; q += .0165) { p.beginPath(); p.moveTo(s, q); p.lineTo(d, q); p.stroke(); }
    p.fillStyle = 'rgba(10,14,32,.5)';
    p.fillRect(s, y - .016, w, .02);
    if (porta !== undefined) {
      p.fillStyle = '#0c1125';
      p.fillRect(x + porta - .02, y - .078, .04, .08);
      p.strokeStyle = 'rgba(120,136,180,.35)';
      p.lineWidth = .003;
      p.strokeRect(x + porta - .02, y - .078, .04, .08);
    }
    // Tetto
    if (tipo === 'fronte') {
      p.fillStyle = 'rgba(6,9,24,.45)';
      poligono(p, [[s, alto], [x, colmo], [d, alto], [d, alto + .034], [x, colmo + .046], [s, alto + .034]]); p.fill();
      coltre(p, [[s - sporto, alto + .018], [x, colmo - .004], [d + sporto, alto + .018]], .03, seme);
    } else {
      p.fillStyle = 'rgba(6,9,24,.5)';
      p.fillRect(s, alto - .01, w, .02);
      p.fillStyle = lineare(p, 0, colmo, 0, alto, [0, '#dce7f9'], [.55, '#b4c5e5'], [1, '#7f94c1']);
      p.beginPath();
      p.moveTo(s - sporto, alto + .004);
      p.quadraticCurveTo(s + .006, colmo + tetto * .3, s + .034, colmo);
      p.quadraticCurveTo(x, colmo - .012, d - .034, colmo);
      p.quadraticCurveTo(d - .006, colmo + tetto * .3, d + sporto, alto + .004);
      p.quadraticCurveTo(x, alto + .016, s - sporto, alto + .004);
      p.fill();
      const ombra = lineare(p, s, 0, d, 0, [.45, 'rgba(60,80,130,0)'], [1, 'rgba(60,80,130,.5)']);
      p.fillStyle = ombra; p.fill();
    }
  }

  function sagomaFinestra(p, f, cresci = 0) {
    const x = f.x - f.w / 2 - cresci, y = f.y - f.h / 2 - cresci, w = f.w + cresci * 2, h = f.h + cresci * 2;
    p.beginPath();
    if (f.arco) { p.moveTo(x, y + h); p.lineTo(x, y + w / 2); p.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 0); p.lineTo(x + w, y + h); p.closePath(); }
    else p.rect(x, y, w, h);
  }

  function traversine(p, f) {
    p.strokeStyle = '#141a30';
    p.lineWidth = .0048;
    p.beginPath();
    p.moveTo(f.x, f.y - f.h / 2); p.lineTo(f.x, f.y + f.h / 2);
    p.moveTo(f.x - f.w / 2, f.y - f.h * .08); p.lineTo(f.x + f.w / 2, f.y - f.h * .08);
    p.stroke();
  }

  function disegnaVillaggio(p) {
    // Collina dietro le case
    p.fillStyle = lineare(p, 0, .28, 0, .5, [0, '#7f95c4'], [1, '#5d74a8']);
    p.beginPath();
    p.moveTo(-1.1, .33);
    p.bezierCurveTo(-.6, .27, -.3, .36, 0, .33);
    p.bezierCurveTo(.35, .3, .7, .35, 1.1, .3);
    p.lineTo(1.1, 1); p.lineTo(-1.1, 1);
    p.fill();

    disegnaAbete(p);

    casa(p, { x: -.685, y: .375, w: .235, h: .125, tetto: .1, tipo: 'lato', camino: .05, seme: 3 });
    casa(p, { x: .65, y: .385, w: .24, h: .13, tetto: .1, tipo: 'lato', camino: -.08, seme: 4 });
    casa(p, { x: -.45, y: .385, w: .215, h: .2, tetto: .145, tipo: 'fronte', camino: .055, porta: -.047, seme: 5 });
    casa(p, { x: .41, y: .39, w: .215, h: .2, tetto: .15, tipo: 'fronte', camino: -.075, porta: -.045, seme: 6 });
    casa(p, { x: -.227, y: .375, w: .19, h: .115, tetto: .085, tipo: 'lato', seme: 7 });

    // Cappella: navata, campanile con cuspide
    casa(p, { x: .197, y: .385, w: .135, h: .19, tetto: .105, tipo: 'fronte', seme: 8 });
    p.fillStyle = lineare(p, .165, 0, .23, 0, [0, '#343b5b'], [1, '#191e37']);
    p.fillRect(.172, -.03, .05, .11);
    p.fillStyle = '#0c1125';
    p.beginPath(); p.arc(.197, .017, .011, Math.PI, 0); p.lineTo(.208, .045); p.lineTo(.186, .045); p.fill();
    p.fillStyle = lineare(p, .16, 0, .235, 0, [0, '#d5e1f6'], [.5, '#a9bbdf'], [1, '#6f85b5']);
    poligono(p, [[.16, -.026], [.197, -.17], [.234, -.026]]); p.fill();
    p.strokeStyle = '#c9a063';
    p.lineWidth = .0045;
    p.beginPath(); p.moveTo(.197, -.168); p.lineTo(.197, -.215); p.moveTo(.184, -.199); p.lineTo(.21, -.199); p.stroke();

    // Finestre spente
    for (const f of FINESTRE) {
      sagomaFinestra(p, f, .0075);
      p.fillStyle = '#2b3253'; p.fill();
      sagomaFinestra(p, f);
      p.fillStyle = lineare(p, f.x - f.w / 2, f.y - f.h / 2, f.x + f.w / 2, f.y + f.h / 2, [0, '#22305a'], [1, '#0d142c']);
      p.fill();
      traversine(p, f);
      p.fillStyle = '#cbd8ef';
      p.fillRect(f.x - f.w / 2 - .01, f.y + f.h / 2 + .004, f.w + .02, .008);
    }

    // Neve in primo piano
    p.fillStyle = lineare(p, 0, .37, 0, 1, [0, '#b9c9e8'], [.22, '#96aad4'], [.6, '#566c9f'], [1, '#27365f']);
    p.beginPath();
    p.moveTo(-1.1, suolo(-1.1));
    for (let x = -1.1; x <= 1.1; x += .02) p.lineTo(x, suolo(x) + .003 * Math.sin(x * 40));
    p.lineTo(1.1, 1.1); p.lineTo(-1.1, 1.1);
    p.fill();
    // Dossi e sentiero
    const dosso = (x, y, rx, ry, colore) => {
      p.save(); p.translate(x, y); p.scale(rx, ry);
      p.fillStyle = radiale(p, 0, 0, 0, 1, [0, colore], [1, colore.replace(/[\d.]+\)$/, '0)')]);
      cerchio(p, 0, 0, 1); p.fill(); p.restore();
    };
    dosso(-.5, .56, .55, .1, 'rgba(210,223,246,.4)');
    dosso(.45, .62, .6, .11, 'rgba(196,211,240,.32)');
    dosso(-.1, .72, .7, .1, 'rgba(38,54,98,.4)');
    dosso(.62, .5, .3, .04, 'rgba(48,66,116,.4)');
    dosso(-.7, .5, .3, .035, 'rgba(48,66,116,.34)');
    p.lineCap = 'round';
    p.strokeStyle = 'rgba(46,64,114,.06)';
    for (let i = 0; i < 9; i++) {
      p.lineWidth = .02 + i * .012;
      p.beginPath();
      p.moveTo(.19, .41); p.bezierCurveTo(.19, .49, -.02, .52, -.13, .62); p.bezierCurveTo(-.24, .74, -.05, .8, -.03, 1);
      p.stroke();
    }
    const r = semina(9);
    for (let i = 0; i < 160; i++) {
      p.fillStyle = `rgba(240,246,255,${.1 + r() * .45})`;
      const x = r() * 2 - 1;
      cerchio(p, x, suolo(x, r()), .0012 + r() * .0022); p.fill();
    }
  }

  function disegnaVetro(p) {
    // Il vetro scurisce verso il bordo, poi prende una riga di luce
    p.fillStyle = radiale(p, 0, 0, .6, 1, [0, 'rgba(5,9,26,0)'], [.62, 'rgba(5,9,26,.2)'], [.9, 'rgba(5,9,26,.62)'], [.965, 'rgba(70,96,150,.5)'], [1, 'rgba(150,175,220,.42)']);
    cerchio(p, 0, 0, 1); p.fill();
    p.save();
    cerchio(p, 0, 0, 1); p.clip();
    // Riflesso caldo in basso a destra
    p.fillStyle = radiale(p, .66, .6, 0, .5, [0, 'rgba(243,190,115,.09)'], [1, 'rgba(243,190,115,0)']);
    p.fillRect(-1, -1, 2, 2);
    // Riflesso ampio in alto a sinistra, tra due archi
    p.fillStyle = lineare(p, -.85, -.6, -.2, .1, [0, 'rgba(222,233,255,.34)'], [.5, 'rgba(222,233,255,.08)'], [1, 'rgba(222,233,255,0)']);
    p.beginPath();
    p.arc(0, 0, .945, Math.PI * .93, Math.PI * 1.5);
    p.bezierCurveTo(-.42, -.84, -.72, -.5, -.923, .205);
    p.fill();
    // Una finestra lontana che si specchia
    p.save();
    p.rotate(-.47);
    p.fillStyle = 'rgba(236,243,255,.2)';
    for (const [a, b] of [[-.1, -.008], [.008, .1]]) for (const [c, d] of [[.79, .846], [.856, .905]]) {
      p.beginPath();
      p.arc(0, 0, d, -Math.PI / 2 + a, -Math.PI / 2 + b);
      p.arc(0, 0, c, -Math.PI / 2 + b, -Math.PI / 2 + a, true);
      p.fill();
    }
    p.restore();
    // Filo di luce opposto
    p.lineCap = 'round';
    p.lineWidth = .012;
    p.strokeStyle = lineare(p, .9, .1, .3, .9, [0, 'rgba(246,211,158,0)'], [.45, 'rgba(246,211,158,.5)'], [1, 'rgba(246,211,158,0)']);
    p.beginPath(); p.arc(0, 0, .955, .1, 1.2); p.stroke();
    p.restore();
    p.lineWidth = .006;
    p.strokeStyle = lineare(p, -.7, -.7, .7, .7, [0, 'rgba(214,227,252,.85)'], [.45, 'rgba(140,164,212,.3)'], [1, 'rgba(246,211,158,.5)']);
    cerchio(p, 0, 0, .996); p.stroke();
  }

  function disegnaPiano(p) {
    // Ombra e luce sul piano d'appoggio
    p.save(); p.translate(0, 1.61); p.scale(1, .1);
    p.fillStyle = radiale(p, 0, 0, .3, 1.32, [0, 'rgba(243,190,115,.16)'], [1, 'rgba(243,190,115,0)']);
    cerchio(p, 0, 0, 1.32); p.fill();
    p.fillStyle = radiale(p, 0, 0, .5, 1, [0, 'rgba(2,4,12,.95)'], [.6, 'rgba(2,4,12,.7)'], [1, 'rgba(2,4,12,0)']);
    cerchio(p, 0, 0, 1); p.fill();
    p.restore();
  }

  function disegnaBase(p) {
    // Profilo tornito: collo, gola, tamburo, zoccolo. In alto segue il collare,
    // che passa davanti al vetro.
    const profilo = [[.86, .652], [.9, .664], [.925, .646], [.955, .632], [.985, .646], [1.02, .664], [1.2, .7], [1.385, .728], [1.41, .75], [1.425, .782], [1.45, .8], [1.55, .806], [1.585, .796], [1.6, .77]];
    p.beginPath();
    p.moveTo(-profilo[0][1], profilo[0][0]);
    for (let i = 1; i < profilo.length; i++) p.lineTo(-profilo[i][1], profilo[i][0]);
    p.quadraticCurveTo(0, 1.69, profilo.at(-1)[1], profilo.at(-1)[0]);
    for (let i = profilo.length - 1; i >= 0; i--) p.lineTo(profilo[i][1], profilo[i][0]);
    p.quadraticCurveTo(0, 1.0, -profilo[0][1], profilo[0][0]);
    p.closePath();
    // Lacca rosso scuro: luce fredda a sinistra, calda a destra
    p.fillStyle = lineare(p, -.8, 0, .8, 0, [0, '#12040a'], [.07, '#2a0a11'], [.2, '#5a1520'], [.3, '#6f1c27'], [.42, '#561420'], [.68, '#380b13'], [.86, '#4d111a'], [.94, '#2a080e'], [1, '#100306']);
    p.fill();
    p.save(); p.clip();
    const curva = (y, larga, colore, spesso) => {
      p.strokeStyle = colore; p.lineWidth = spesso;
      p.beginPath(); p.moveTo(-larga, y); p.quadraticCurveTo(0, y + .1, larga, y); p.stroke();
    };
    // Volume: gola in ombra sotto il collare, zoccolo che riprende luce
    p.fillStyle = lineare(p, 0, .86, 0, 1.68, [0, 'rgba(0,0,0,.6)'], [.16, 'rgba(0,0,0,.12)'], [.5, 'rgba(0,0,0,0)'], [.7, 'rgba(0,0,0,.28)'], [1, 'rgba(0,0,0,.4)']);
    p.fillRect(-1, .7, 2, 1);
    // Riflesso morbido della lacca, a fasce sempre più strette
    for (let i = 0; i < 9; i++) {
      const largo = .07 * (1 - i / 9);
      p.fillStyle = lineare(p, 0, 1.03, 0, 1.4, [0, 'rgba(255,226,214,0)'], [.25, 'rgba(255,226,214,.022)'], [.8, 'rgba(255,226,214,.018)'], [1, 'rgba(255,226,214,0)']);
      p.beginPath(); p.moveTo(-.43 - largo * .8, 1.03); p.lineTo(-.43 + largo * .8, 1.03); p.lineTo(-.47 + largo, 1.42); p.lineTo(-.47 - largo, 1.42); p.fill();
    }
    // Modanature: gola, fregio sottile, bordo dello zoccolo
    curva(.952, .64, 'rgba(6,0,2,.75)', .02);
    curva(.978, .65, 'rgba(236,170,140,.2)', .005);
    curva(1.392, .74, 'rgba(6,0,2,.7)', .016);
    curva(1.412, .76, 'rgba(240,178,146,.34)', .005);
    curva(1.436, .8, 'rgba(240,178,146,.1)', .02);
    curva(1.47, .81, 'rgba(6,0,2,.4)', .008);
    curva(1.575, .81, 'rgba(6,0,2,.5)', .03);
    p.restore();

    // Collare d'ottone: due anelli sottili con una gola scura in mezzo
    const ottone = lineare(p, -.66, 0, .66, 0, [0, '#2f1f0d'], [.1, '#7b5729'], [.24, '#e9cb90'], [.3, '#f6e0ae'], [.4, '#a87b40'], [.62, '#624420'], [.82, '#c89b59'], [.9, '#86602f'], [1, '#2b1b0b']);
    const fascia = (y0, w0, y1, w1, riempi) => {
      p.fillStyle = riempi;
      p.beginPath();
      p.moveTo(-w0, y0); p.quadraticCurveTo(0, y0 + .14, w0, y0);
      p.lineTo(w1, y1); p.quadraticCurveTo(0, y1 + .14, -w1, y1);
      p.closePath(); p.fill();
    };
    fascia(.775, .628, .872, .656, '#1c1107');
    fascia(.775, .628, .806, .645, ottone);
    fascia(.82, .643, .868, .66, ottone);
    p.lineWidth = .004;
    for (const [y, w] of [[.777, .628], [.822, .643]]) {
      p.strokeStyle = 'rgba(255,244,216,.5)';
      p.beginPath(); p.moveTo(-w, y); p.quadraticCurveTo(0, y + .14, w, y); p.stroke();
    }
  }

  // Bagliori pronti da copiare: costano meno di un gradiente per fotogramma
  function bagliore(lato, ...tappe) {
    const c = document.createElement('canvas');
    c.width = c.height = lato;
    const p = c.getContext('2d');
    p.fillStyle = radiale(p, lato / 2, lato / 2, 0, lato / 2, ...tappe);
    p.fillRect(0, 0, lato, lato);
    return c;
  }
  const fiocco = bagliore(32, [0, 'rgba(255,255,255,1)'], [.42, 'rgba(240,246,255,.9)'], [.72, 'rgba(220,232,252,.28)'], [1, 'rgba(220,232,252,0)']);
  const caldo = bagliore(128, [0, 'rgba(255,214,150,.85)'], [.25, 'rgba(243,190,115,.38)'], [.6, 'rgba(243,190,115,.1)'], [1, 'rgba(243,190,115,0)']);

  function misura() {
    const { width, height } = elementi.scena.getBoundingClientRect();
    if (!width || !height) return;
    vista.densita = Math.min(window.devicePixelRatio || 1, 2);
    vista.larghezza = width;
    vista.altezza = height;
    vista.raggio = Math.min(width / 2.22, height / 2.78);
    vista.cx = width / 2;
    vista.cy = height - vista.raggio * 1.74;
    const { raggio: R, cx, cy, densita } = vista;
    tela.width = Math.round(width * densita);
    tela.height = Math.round(height * densita);

    const metti = (el, x, y, r) => Object.assign(el.style, {
      left: `${cx + (x - r) * R}px`, top: `${cy + (y - r) * R}px`, width: `${r * 2 * R}px`, height: `${r * 2 * R}px`
    });
    metti(elementi.palla, 0, 0, 1);
    metti(elementi.chiavetta, CHIAVE.x, CHIAVE.y, CHIAVE.raggio);
    metti(elementi.alone, 0, .05, 1.9);
    telaChiave.width = telaChiave.height = Math.round(CHIAVE.raggio * 2 * R * densita);

    strati = {
      cielo: strato(-1, -1, 2, 2, disegnaCielo),
      lontano: strato(-1.05, -.3, 2.1, 1.3, disegnaLontano),
      villaggio: strato(-1.05, -.55, 2.1, 1.65, disegnaVillaggio),
      vetro: strato(-1.01, -1.01, 2.02, 2.02, disegnaVetro),
      piano: strato(-1.35, 1.4, 2.7, .4, disegnaPiano),
      base: strato(-.85, .75, 1.7, .95, disegnaBase)
    };
    preparaNeve();
    if (fase === 'augurio') componiAugurio(true);
    angoloDisegnato = null;
  }

  /* ---------- 7. Neve ----------
     I fiocchi lontani cadono sempre; quelli vicini si posano e aspettano la musica. */
  let neve = [];
  let vento = 0;           // agitazione lasciata da note e scossoni
  let vortice = 0;         // rotazione dell'acqua dopo uno scossone
  let velo = 1;            // con il movimento ridotto la neve sfuma invece di volare

  function nuovoFiocco(lontano, inAlto) {
    const f = { lontano, z: lontano ? caso(.4, .75) : caso(.7, 1.35), fase: caso(0, TAU), vx: 0, vy: 0, posato: false };
    f.fondo = lontano ? 0 : Math.pow(Math.random(), .8);
    const a = caso(0, TAU), r = Math.sqrt(Math.random()) * .95;
    f.x = Math.cos(a) * r;
    f.y = Math.sin(a) * r;
    if (inAlto) f.y = -Math.sqrt(Math.max(0, .9 - f.x * f.x));
    const terra = suolo(f.x, f.fondo);
    if (f.y > terra) f.y = lontano ? caso(-.6, terra) : terra;
    return f;
  }

  function preparaNeve() {
    const quanti = vista.raggio < 190 ? 620 : 980;
    neve = Array.from({ length: quanti }, (_, i) => {
      const f = nuovoFiocco(i < quanti * .26, false);
      // All'inizio la palla è ferma da un po': quasi tutta la neve è a terra
      if (!f.lontano && (ridotto.matches ? Math.random() < .55 : Math.random() < .9)) { f.y = suolo(f.x, f.fondo); f.posato = true; }
      if (f.x * f.x + f.y * f.y > .9) { f.x *= .8; f.y = f.posato ? suolo(f.x, f.fondo) : f.y * .8; }
      return f;
    });
  }

  // Una nota solleva la neve: di più se è lunga, e soprattutto sotto la sua finestra
  function soffia(x, durata) {
    const forza = limita(.28 + durata * .24, .3, 1.35);
    vento = Math.min(1.3, vento + forza * .34);
    for (const f of neve) {
      const vicino = Math.exp(-Math.pow((f.x - x) / .42, 2));
      if (f.posato) {
        if (Math.random() < (.05 + .5 * vicino) * forza) {
          f.posato = false;
          f.vy = -caso(.45, 1.55) * forza * (.55 + .6 * vicino);
          f.vx = caso(-.35, .35) * forza;
        }
      } else if (!f.lontano) f.vy -= caso(.1, .55) * forza * (.25 + vicino);
      else f.vy -= caso(0, .12) * forza;
    }
  }

  // Scossone laterale: il vetro si muove, la neve resta indietro
  function scuoti(dv) {
    const colpo = Math.abs(dv);
    vento = Math.min(1.9, vento + colpo * .3);
    vortice = limita(vortice - dv * .12, -.8, .8);
    for (const f of neve) {
      if (f.posato) {
        if (Math.random() < colpo * .16) {
          f.posato = false;
          f.vy = -caso(.3, 1.5) * Math.min(1.3, .35 + colpo);
          f.vx = -dv * caso(0, .7) + caso(-.3, .3);
        }
      } else {
        f.vx += caso(-.3, .3) * colpo - dv * caso(0, .5);
        f.vy += caso(-.4, .2) * colpo;
      }
    }
  }

  function muoviNeve(dt, t) {
    vento *= Math.exp(-dt / 1.5);
    vortice *= Math.exp(-dt / 1.7);
    const fermo = fase === 'augurio';
    const giro = .035 + vento * .42;
    const attrito = 1 - Math.exp(-dt / .42);
    for (const f of neve) {
      if (f.posato) continue;
      const ux = (Math.sin(f.y * 4.3 + t * .9 + f.fase * .5) + .6 * Math.sin(f.y * 9.1 - t * 1.7 + f.fase * 2)) * giro - f.y * vortice;
      const uy = (Math.sin(f.x * 4.9 - t * .75 + f.fase * .7) + .6 * Math.sin(f.x * 8.3 + t * 1.4 + f.fase * 3)) * giro * .75 + f.x * vortice;
      f.vx += (ux - f.vx) * attrito;
      f.vy += (uy + .075 + .1 * f.z - f.vy) * attrito;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      // Il vetro li trattiene
      const r2 = f.x * f.x + f.y * f.y;
      if (r2 > .925) {
        const r = Math.sqrt(r2), nx = f.x / r, ny = f.y / r, fuori = f.vx * nx + f.vy * ny;
        f.x = nx * .961; f.y = ny * .961;
        if (fuori > 0) {
          // Rimbalzo morbido, ognuno a modo suo: così non si ammucchiano
          const torna = 1 + caso(.15, .95), lato = caso(-.35, .35) * fuori;
          f.vx -= nx * fuori * torna + ny * lato;
          f.vy -= ny * fuori * torna - nx * lato;
        }
      }
      const terra = suolo(f.x, f.fondo);
      if (f.y >= terra && f.vy > -.05) {
        if (f.lontano && !fermo) Object.assign(f, nuovoFiocco(true, true));
        else { f.y = terra; f.vx = f.vy = 0; f.posato = true; }
      }
    }
    // Finito l'augurio, i fiocchi lontani riprendono a cadere
    if (!fermo) for (const f of neve) if (f.lontano && f.posato && Math.random() < dt * .5) Object.assign(f, nuovoFiocco(true, true));
  }

  function disegnaFiocco(p, x, y, r, alfa) {
    p.globalAlpha = alfa;
    p.drawImage(fiocco, x - r, y - r, r * 2, r * 2);
  }
  // Sul telefono il fiocco non scende mai sotto il pixel e mezzo
  const grandezza = z => Math.max(.0098 * z, 1.15 * z / vista.raggio);

  /* ---------- 8. Augurio scritto dai fiocchi ---------- */
  const lettere = { punti: [], nato: 0, via: 0, testo: null, corpo: 0 };
  let sguardo = 0;         // 0 = villaggio, 1 = cielo con l'augurio
  let tendina = 0;         // dissolvenza per il movimento ridotto

  // Bodoni Moda ha tratti più robusti nei corpi piccoli: si scrive piccolo e si
  // ingrandisce, così anche i filetti sottili ricevono abbastanza fiocchi.
  const CORPO = 11;
  const FONT_AUGURIO = `600 ${CORPO}px "Bodoni Moda", "Bodoni 72", Didot, serif`;

  const nomeScritto = () => pulisciNome(elementi.nome.value).trim();

  function testoAugurio() {
    const nome = nomeScritto();
    return nome ? ['Buon Natale,', nome] : ['Buon Natale'];
  }

  function impagina(p, righe) {
    const alte = righe.length > 1 ? [-.36, -.1] : [-.2];
    return righe.map((testo, i) => {
      p.font = FONT_AUGURIO;
      // Ogni riga deve stare dentro il vetro alla sua altezza
      const spazio = 2 * Math.sqrt(1 - Math.pow(Math.abs(alte[i]) + .1, 2)) - .34;
      const corpo = Math.min(.262, spazio / (p.measureText(testo).width / CORPO));
      return { testo, corpo, y: alte[i] };
    });
  }

  function scriviAugurio(p, scala) {
    p.textAlign = 'center';
    p.textBaseline = 'alphabetic';
    for (const riga of impagina(p, testoAugurio())) {
      const ingrandisci = riga.corpo * scala / CORPO;
      p.save();
      p.translate(0, riga.y * scala);
      p.scale(ingrandisci, ingrandisci);
      p.font = FONT_AUGURIO;
      p.fillText(riga.testo, 0, 0);
      p.restore();
    }
  }

  // Legge i pixel del testo e ne ricava il posto di ogni fiocco
  function componiAugurio(subito) {
    const lato = 900, meta = lato / 2;
    const c = document.createElement('canvas');
    c.width = c.height = lato;
    const p = c.getContext('2d', { willReadFrequently: true });
    p.translate(meta, meta);
    p.fillStyle = '#fff';
    scriviAugurio(p, meta);
    const dati = p.getImageData(0, 0, lato, lato).data;
    const massimo = vista.raggio < 190 ? 1700 : 3000;
    let punti = [];
    for (let passo = vista.raggio < 190 ? 6 : 4.6; ; passo += .4) {
      punti = [];
      for (let y = 0, fila = 0; y < lato; y += passo, fila++) for (let x = fila % 2 ? passo / 2 : 0; x < lato; x += passo) {
        const px = limita(x + caso(-.8, .8), 0, lato - 1) | 0, py = limita(y + caso(-.8, .8), 0, lato - 1) | 0;
        if (dati[(py * lato + px) * 4 + 3] > 120) punti.push({ x: px / meta - 1, y: py / meta - 1 });
      }
      if (punti.length <= massimo) break;
    }
    for (const q of punti) Object.assign(q, {
      attesa: caso(0, 2.3), viaggio: caso(2.2, 3.8), salto: caso(.45, 1), onda: caso(.03, .1) * (Math.random() < .5 ? -1 : 1), fase: caso(0, TAU), z: caso(.72, 1.05)
    });
    lettere.punti = punti;
    lettere.via = 0;
    lettere.nato = performance.now() / 1000 - (subito ? 20 : 0);
    lettere.strato = strato(-1, -.75, 2, .8, q => { q.fillStyle = '#e9f0fc'; q.save(); q.scale(.01, .01); scriviAugurio(q, 100); q.restore(); });
  }

  let rinvioAugurio = 0;
  async function mostraAugurio() {
    cambiaFase('augurio');
    vento = Math.min(vento, .25);
    vortice = 0;
    elementi.annuncio.textContent = testoAugurio().join(' ');
    try { await document.fonts.load(FONT_AUGURIO, testoAugurio().join(' ')); } catch { /* resta il serif di sistema */ }
    clearTimeout(rinvioAugurio);
    rinvioAugurio = setTimeout(() => { if (fase === 'augurio') componiAugurio(ridotto.matches); }, 1300);
  }

  function sciogliAugurio() {
    clearTimeout(rinvioAugurio);
    elementi.annuncio.textContent = '';
    if (lettere.punti.length) lettere.via = performance.now() / 1000;
  }

  function disegnaAugurio(p, t) {
    if (!lettere.punti.length) return;
    const eta = t - lettere.nato;
    const via = lettere.via ? t - lettere.via : 0;
    if (via > 1.6) { lettere.punti = []; lettere.via = 0; return; }
    const sfuma = 1 - dolce(limita(via / 1.4, 0, 1));
    const cade = ridotto.matches ? 0 : via * via * .32;
    // Una brina leggera dietro i fiocchi: il nome si legge anche piccolo
    p.globalAlpha = .5 * dolce(limita((eta - 4) / 2.2, 0, 1)) * sfuma * (ridotto.matches ? tendaAperta() : 1);
    posa(p, { ...lettere.strato, y: lettere.strato.y + cade });
    for (const q of lettere.punti) {
      const u = limita((eta - q.attesa) / q.viaggio, 0, 1);
      if (u <= 0) continue;
      const resta = 1 - Math.sin(u * Math.PI / 2);
      const x = q.x + Math.sin(q.fase + u * 5) * q.onda * resta;
      const y = q.y - q.salto * resta + cade * (.6 + q.z);
      disegnaFiocco(p, x, y, grandezza(q.z), limita(u * 4, 0, 1) * sfuma * (ridotto.matches ? tendaAperta() : .96));
    }
    p.globalAlpha = 1;
  }
  const tendaAperta = () => dolce(limita(sguardo * 2 - 1, 0, 1));

  /* ---------- 9. Fotogramma ---------- */
  let ultimo = 0, impulsoStella = 0, angoloDisegnato = null, augurioAvviato = false;
  const spinta = { x: 0, v: 0, meta: 0, tenuta: false };   // spostamento della palla, in raggi

  function accendi(evento) {
    const { nota, secondi } = evento;
    const i = ALTEZZE.indexOf(nota.altezza);
    luci[i].tieni = Math.max(.12, secondi * .55);
    luci[i].spegne = .5 + secondi * .3;
    luci[i].accesa = true;
    impulsoStella = Math.max(impulsoStella, .55 + Math.min(.45, nota.durata * .15));
    if (!ridotto.matches) soffia(FINESTRE[i].x, nota.durata);
  }

  function fotogramma(ms) {
    requestAnimationFrame(fotogramma);
    const t = ms / 1000, dt = limita(t - ultimo, 0, .05);
    ultimo = t;
    if (!strati.cielo) return;

    // Mezzi giri dati con un tocco: la chiavetta li fa a vista
    if (molla.daAggiungere > 0) {
      const passo = Math.min(molla.daAggiungere, dt * OTTAVI_PER_GIRO * 1.15);
      molla.daAggiungere = carica(passo) > 0 ? molla.daAggiungere - passo : 0;
      if (molla.daAggiungere <= 0) { molla.daAggiungere = 0; avviaTra(650); }
      scriviStato();
    }

    // Note che si sentono in questo istante
    const udito = adesso() - ritardo();
    while (eventi.length && eventi[0].tempo <= udito) accendi(eventi.shift());
    const { posizione, carica: rimasta } = ora();
    if (fase === 'suona') {
      mostraRiga(posizione);
      if (!augurioAvviato && posizione > FINE - 2.6) { augurioAvviato = true; mostraAugurio(); }
      else if (!molla.attiva && udito > molla.fermaA) cambiaFase('ferma');
    }
    leggiVolume(dt);

    // Luci e stella
    for (const l of luci) {
      if (l.accesa) {
        l.valore += (1 - l.valore) * (1 - Math.exp(-dt / (ridotto.matches ? .22 : .035)));
        if ((l.tieni -= dt) <= 0) l.accesa = false;
      } else l.valore *= Math.exp(-dt / (ridotto.matches ? .9 : l.spegne || .5));
    }
    impulsoStella *= Math.exp(-dt / (ridotto.matches ? 1.3 : .62));

    muoviPalla(dt);
    if (!ridotto.matches) muoviNeve(dt, t);
    else velo = Math.min(1, velo + dt * 1.6);

    const metaSguardo = fase === 'augurio' ? 1 : 0;
    if (ridotto.matches) sguardo += limita(metaSguardo - sguardo, -dt / 1.8, dt / 1.8);
    else sguardo += (metaSguardo - sguardo) * (1 - Math.exp(-dt / 1.05));

    disegna(t);
    disegnaChiavetta(ridotto.matches && fase === 'suona' && !presa ? angoloFermo : angoloFermo = rimasta / OTTAVI_PER_GIRO * TAU);
    elementi.alone.style.opacity = (.1 + livello * .8 + (fase === 'augurio' ? .14 * sguardo : 0)).toFixed(3);
    if (!ridotto.matches) elementi.alone.style.transform = `scale(${(.9 + livello * .14).toFixed(3)})`;
  }
  let angoloFermo = 0;

  function disegna(t) {
    const p = penna, scala = vista.raggio * vista.densita;
    p.setTransform(1, 0, 0, 1, 0, 0);
    p.clearRect(0, 0, tela.width, tela.height);
    p.setTransform(scala, 0, 0, scala, vista.cx * vista.densita, vista.cy * vista.densita);
    posa(p, strati.piano);

    p.save();
    cerchio(p, 0, 0, .997); p.clip();
    posa(p, strati.cielo);

    // Lo sguardo sale: il villaggio scende e si scurisce
    const salto = ridotto.matches ? (sguardo > .5 ? 1 : 0) : dolce(limita(sguardo, 0, 1));
    p.save();
    p.translate(0, salto * SALITA * .8);
    posa(p, strati.lontano);
    p.restore();

    p.save();
    p.translate(0, salto * SALITA);
    const alfaNeve = ridotto.matches ? velo : 1;
    for (const f of neve) if (f.lontano && !f.posato) disegnaFiocco(p, f.x, f.y, grandezza(f.z) * .8, .5 * alfaNeve);
    p.globalAlpha = 1;
    posa(p, strati.villaggio);
    disegnaLuci(p, salto);
    disegnaStella(p, t);
    p.restore();

    if (salto > 0) {
      p.fillStyle = `rgba(7,13,32,${.42 * salto})`;
      p.fillRect(-1, -1, 2, 2);
      p.save(); p.translate(0, salto * SALITA); p.globalAlpha = salto; disegnaStella(p, t); p.restore();
    }

    p.save();
    p.translate(0, salto * SALITA);
    for (const f of neve) if (!f.lontano) disegnaFiocco(p, f.x, f.y, grandezza(f.z) * (f.posato ? .74 : 1), (f.posato ? .22 + .3 * f.fondo : .92) * alfaNeve * (1 - .5 * salto));
    p.restore();
    disegnaAugurio(p, performance.now() / 1000);

    if (ridotto.matches) {
      const buio = 1 - Math.abs(sguardo * 2 - 1);
      if (buio > 0) { p.fillStyle = `rgba(7,13,32,${dolce(buio)})`; p.fillRect(-1, -1, 2, 2); }
    }
    p.restore();
    p.globalAlpha = 1;
    posa(p, strati.vetro);
    posa(p, strati.base);
    disegnaIntarsi(p);
  }

  function disegnaLuci(p, salto) {
    p.globalCompositeOperation = 'lighter';
    // Il volume scalda l'aria sopra i tetti
    p.globalAlpha = limita(livello * .42, 0, 1);
    p.drawImage(caldo, -.95, -.32, 1.9, 1.15);
    FINESTRE.forEach((f, i) => {
      const v = Math.max(luci[i].valore, .13 + salto * .5);
      p.globalAlpha = v;
      p.drawImage(caldo, f.x - .2, f.y - .2, .4, .4);
      p.globalAlpha = v * .85;
      p.drawImage(caldo, f.x - .19, suolo(f.x) - .02, .38, .15);
    });
    p.globalCompositeOperation = 'source-over';
    FINESTRE.forEach((f, i) => {
      const v = Math.max(luci[i].valore, .13 + salto * .5);
      sagomaFinestra(p, f);
      p.globalAlpha = Math.min(1, v * 1.1);
      p.fillStyle = v > .6 ? '#ffe2ae' : '#f3be73';
      p.fill();
      p.globalAlpha = 1;
      traversine(p, f);
    });
    p.globalAlpha = 1;
  }

  // Stella: un nucleo e raggi sottili, senza contorno
  function disegnaStella(p, t) {
    const forza = impulsoStella;
    const cresce = ridotto.matches ? 0 : forza;
    const lungo = .085 + .085 * cresce, corto = .036 + .03 * cresce;
    const base = p.globalAlpha;
    p.save();
    p.translate(STELLA.x, STELLA.y);
    p.globalCompositeOperation = 'lighter';
    p.globalAlpha = base * (.45 + .55 * forza);
    const alone = .17 + .15 * cresce;
    p.drawImage(caldo, -alone, -alone, alone * 2, alone * 2);
    p.globalCompositeOperation = 'source-over';
    p.globalAlpha = base * (.78 + .22 * forza);
    const raggio = (lunghezza, largo) => {
      p.beginPath();
      p.moveTo(0, -lunghezza); p.quadraticCurveTo(largo * .35, -largo * .35, largo, 0);
      p.quadraticCurveTo(largo * .35, largo * .35, 0, lunghezza);
      p.quadraticCurveTo(-largo * .35, largo * .35, -largo, 0);
      p.quadraticCurveTo(-largo * .35, -largo * .35, 0, -lunghezza);
      p.fill();
    };
    p.fillStyle = '#ffe9c4';
    raggio(lungo, .02); p.save(); p.rotate(Math.PI / 2); raggio(lungo * .72, .02); p.restore();
    p.fillStyle = 'rgba(255,224,170,.8)';
    p.save(); p.rotate(Math.PI / 4); raggio(corto, .013); p.rotate(Math.PI / 2); raggio(corto, .013); p.restore();
    p.fillStyle = '#fffaf0';
    cerchio(p, 0, 0, .013); p.fill();
    p.restore();
  }

  // Sei intarsi sullo zoccolo: uno per verso, accesi quanto la carica
  function disegnaIntarsi(p) {
    const giri = ora().carica / OTTAVI_PER_GIRO;
    for (let i = 0; i < 6; i++) {
      const u = (i - 2.5) / 2.5, x = u * .3, y = 1.572 - .012 * u * u;
      const v = limita(giri - i, 0, 1);
      p.fillStyle = '#2a080d';
      cerchio(p, x, y, .0165); p.fill();
      p.fillStyle = '#8d6632';
      cerchio(p, x, y, .0115); p.fill();
      if (v > 0) {
        p.globalAlpha = v;
        p.drawImage(caldo, x - .06, y - .06, .12, .12);
        p.fillStyle = '#ffe2ae';
        cerchio(p, x, y, .0115); p.fill();
        p.globalAlpha = 1;
      }
    }
  }

  /* ---------- 10. Chiavetta ----------
     Vista di fronte. La luce resta ferma mentre l'ottone gira. */
  const forma = (() => {
    const s = new Path2D();
    for (const lato of [-1, 1]) {
      s.moveTo(0, -.07);
      s.bezierCurveTo(lato * .2, -.075, lato * .2, -.12, lato * .3, -.24);
      s.bezierCurveTo(lato * .42, -.4, lato * .93, -.42, lato * .93, 0);
      s.bezierCurveTo(lato * .93, .42, lato * .42, .4, lato * .3, .24);
      s.bezierCurveTo(lato * .2, .12, lato * .2, .075, 0, .07);
      s.closePath();
      // Foro a goccia nell'ala
      s.moveTo(lato * .36, 0);
      s.bezierCurveTo(lato * .46, -.24, lato * .78, -.27, lato * .78, 0);
      s.bezierCurveTo(lato * .78, .27, lato * .46, .24, lato * .36, 0);
      s.closePath();
    }
    return s;
  })();

  function disegnaChiavetta(angolo) {
    if (angolo === angoloDisegnato) return;
    angoloDisegnato = angolo;
    const p = pennaChiave, lato = telaChiave.width, m = lato / 2, k = m * .92;
    p.setTransform(1, 0, 0, 1, 0, 0);
    p.clearRect(0, 0, lato, lato);
    const girata = (dx, dy) => {
      const g = new Path2D();
      g.addPath(forma, new DOMMatrix().translate(m + dx * k, m + dy * k).rotate(angolo * 180 / Math.PI).scale(k));
      return g;
    };
    // Rosetta fissata alla base
    p.fillStyle = radiale(p, m, m, k * .1, k * .34, [0, 'rgba(8,1,3,.9)'], [.7, 'rgba(8,1,3,.5)'], [1, 'rgba(8,1,3,0)']);
    cerchio(p, m, m, k * .34); p.fill();
    // Ombra sulla lacca, poi lo spessore del metallo
    p.save();
    p.shadowColor = 'rgba(6,0,2,.85)';
    p.shadowBlur = k * .12;
    p.shadowOffsetX = k * .04;
    p.shadowOffsetY = k * .1;
    p.fillStyle = '#4a3014';
    p.fill(girata(.008, .03), 'evenodd');
    p.restore();
    p.fillStyle = '#5b3c1a';
    p.fill(girata(.004, .016), 'evenodd');
    // Ottone
    const sopra = girata(0, 0);
    p.fillStyle = lineare(p, m - k * .7, m - k * .75, m + k * .7, m + k * .75, [0, '#fbe6ba'], [.24, '#e3bb78'], [.44, '#b58747'], [.56, '#cfa25d'], [.76, '#83592a'], [1, '#c4975a']);
    p.fill(sopra, 'evenodd');
    p.lineWidth = Math.max(1, k * .013);
    p.strokeStyle = lineare(p, m - k * .6, m - k * .7, m + k * .6, m + k * .7, [0, 'rgba(255,249,230,.95)'], [.5, 'rgba(255,232,186,.3)'], [1, 'rgba(60,36,14,.75)']);
    p.stroke(sopra);
    // Mozzo e perno quadrato
    p.fillStyle = radiale(p, m - k * .05, m - k * .06, 0, k * .19, [0, '#fff0cd'], [.4, '#cda05c'], [1, '#68451f']);
    cerchio(p, m, m, k * .135); p.fill();
    p.strokeStyle = 'rgba(40,22,8,.75)'; p.lineWidth = Math.max(1, k * .012); p.stroke();
    p.save();
    p.translate(m, m); p.rotate(angolo);
    p.fillStyle = '#23140a';
    p.fillRect(-k * .048, -k * .048, k * .096, k * .096);
    p.restore();
  }

  let presa = null, rinvio = 0;
  const avviaTra = ms => { clearTimeout(rinvio); rinvio = setTimeout(() => { if (!presa && molla.daAggiungere <= 0) avvia(); }, ms); };

  function angoloDito(e) {
    const r = elementi.chiavetta.getBoundingClientRect();
    const x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
    return { angolo: Math.atan2(y, x), distanza: Math.hypot(x, y) };
  }

  elementi.chiavetta.addEventListener('pointerdown', e => {
    if (e.button || presa) return;
    elementi.chiavetta.setPointerCapture(e.pointerId);
    clearTimeout(rinvio);
    presa = { id: e.pointerId, ...angoloDito(e), mosso: 0, indietro: 0 };
  });

  elementi.chiavetta.addEventListener('pointermove', e => {
    if (!presa || e.pointerId !== presa.id) return;
    const { angolo, distanza } = angoloDito(e);
    let delta = angolo - presa.angolo;
    if (delta > Math.PI) delta -= TAU;
    if (delta < -Math.PI) delta += TAU;
    presa.angolo = angolo;
    if (distanza < 7) return;                 // troppo vicino al perno: l'angolo non è affidabile
    presa.mosso += Math.abs(delta);
    if (presa.mosso < .12) return;            // finora è solo un tocco
    if (delta > 0) { carica(delta / TAU * OTTAVI_PER_GIRO); presa.indietro = 0; }
    else presa.indietro -= delta;             // all'indietro il cricchetto non prende
    scriviStato();
  });

  function lascia(e) {
    if (!presa || e.pointerId !== presa.id) return;
    const trascinata = presa.mosso >= .12;
    presa = null;
    sbloccaAudio();
    elementi.chiavetta.dataset.trascinata = trascinata ? '1' : '';
    if (trascinata) avviaTra(180);
    scriviStato();
  }
  elementi.chiavetta.addEventListener('pointerup', lascia);
  elementi.chiavetta.addEventListener('pointercancel', lascia);
  elementi.chiavetta.addEventListener('touchend', sbloccaAudio);
  elementi.chiavetta.addEventListener('contextmenu', e => e.preventDefault());

  // Un tocco, un clic o Invio: mezzo giro
  elementi.chiavetta.addEventListener('click', () => {
    if (elementi.chiavetta.dataset.trascinata) { elementi.chiavetta.dataset.trascinata = ''; return; }
    sbloccaAudio();
    clearTimeout(rinvio);
    molla.daAggiungere = Math.min(molla.daAggiungere + OTTAVI_PER_GIRO / 2, FINE);
  });

  /* ---------- 11. Palla da scuotere ---------- */
  let scossa = null;

  function muoviPalla(dt) {
    if (ridotto.matches || !dt) return;
    const prima = spinta.v;
    // Molla smorzata: con il dito segue, da sola torna al centro
    const rigida = spinta.tenuta ? 260 : 95, freno = spinta.tenuta ? 24 : 7.5;
    for (let i = 0; i < 4; i++) {
      const h = dt / 4;
      spinta.v += ((spinta.meta - spinta.x) * rigida - spinta.v * freno) * h;
      spinta.x += spinta.v * h;
    }
    const dv = spinta.v - prima;
    if (Math.abs(dv) > .02) scuoti(dv);
    if (Math.abs(spinta.x) < 1e-4 && Math.abs(spinta.v) < 1e-3 && !spinta.meta) { spinta.x = spinta.v = 0; }
    const px = spinta.x * vista.raggio;
    elementi.carillon.style.transform = px ? `translate3d(${px.toFixed(2)}px,0,0) rotate(${(spinta.x * 11).toFixed(3)}deg)` : '';
  }

  elementi.palla.addEventListener('pointerdown', e => {
    if (e.button || scossa) return;
    elementi.palla.setPointerCapture(e.pointerId);
    scossa = { id: e.pointerId, x: e.clientX, mosso: 0 };
    spinta.tenuta = true;
  });
  elementi.palla.addEventListener('pointermove', e => {
    if (!scossa || e.pointerId !== scossa.id) return;
    const dx = (e.clientX - scossa.x) / vista.raggio;
    scossa.mosso = Math.max(scossa.mosso, Math.abs(e.clientX - scossa.x));
    spinta.meta = .24 * Math.tanh(dx / .55);   // si sposta sempre meno: è un oggetto pesante
  });
  function posaPalla(e) {
    if (!scossa || e.pointerId !== scossa.id) return;
    elementi.palla.dataset.trascinata = scossa.mosso > 6 ? '1' : '';
    if (scossa.mosso > 6 && ridotto.matches) velo = 0, preparaNeve();
    scossa = null;
    spinta.tenuta = false;
    spinta.meta = 0;
  }
  elementi.palla.addEventListener('pointerup', posaPalla);
  elementi.palla.addEventListener('pointercancel', posaPalla);
  elementi.palla.addEventListener('contextmenu', e => e.preventDefault());
  elementi.palla.addEventListener('click', () => {
    if (elementi.palla.dataset.trascinata) { elementi.palla.dataset.trascinata = ''; return; }
    if (ridotto.matches) { velo = 0; preparaNeve(); }
    else spinta.v += (Math.random() < .5 ? -1 : 1) * 1.7;
  });

  /* ---------- 12. Parole e messaggi ---------- */
  let rigaAttiva = -1;
  function mostraRiga(posizione) {
    const riga = posizione >= FINE - .01 ? -1 : Math.floor((posizione + 1e-3) / OTTAVI_PER_GIRO);
    if (riga === rigaAttiva) return;
    rigaAttiva = riga;
    elementi.righe.forEach((li, i) => {
      li.classList.toggle('attiva', i === riga);
      li.classList.toggle('passata', i < riga);
    });
  }

  function cambiaFase(nuova) {
    if (fase === nuova) return;
    const prima = fase;
    fase = nuova;
    if (nuova === 'carica' && prima !== 'ferma') { mostraRiga(-1); augurioAvviato = false; }
    // Le parole restano se la carica finisce a metà
    document.body.classList.toggle('suona', nuova === 'suona' || nuova === 'ferma' || (nuova === 'carica' && molla.posizione > 0));
    scriviStato();
  }

  function quantiGiri(ottavi) {
    const mezzi = Math.round(ottavi / OTTAVI_PER_GIRO * 2), interi = Math.floor(mezzi / 2), mezzo = mezzi % 2;
    if (!interi) return mezzo ? 'mezzo giro' : 'appena iniziata';
    return `${interi} ${interi === 1 ? 'giro' : 'giri'}${mezzo ? ' e mezzo' : ''}`;
  }

  function scriviStato() {
    const piena = FINE - molla.posizione - molla.carica < .05;
    let testo;
    if (presa && presa.indietro > 1.2) testo = 'Dall’altra parte: si carica in senso orario.';
    else if (fase === 'carica' || (fase === 'suona' && (presa || molla.daAggiungere))) testo = piena ? 'Carica completa.' : `Carica: ${quantiGiri(molla.carica)}.`;
    else testo = {
      attesa: 'Gira la chiavetta in tondo, poi lasciala andare.',
      suona: ridotto.matches ? 'Un giro di chiavetta, un verso.' : 'Trascina la palla di lato per agitare la neve.',
      ferma: 'La carica è finita. Ancora qualche giro.',
      augurio: 'Gira la chiavetta per riascoltarlo.'
    }[fase];
    if (elementi.stato.textContent !== testo) elementi.stato.textContent = testo;
  }

  /* ---------- 13. Dedica e link da regalare ----------
     Il nome viaggia dopo il # e si usa solo come testo: mai come HTML. */
  const MAX_NOME = 20;
  function pulisciNome(testo) {
    const pulito = String(testo).normalize('NFC').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trimStart();
    return [...pulito].slice(0, MAX_NOME).join('');
  }

  function leggiNomeDalLink() {
    const nome = new URLSearchParams(location.hash.slice(1)).get('per');
    if (nome) elementi.nome.value = pulisciNome(nome).trim();
  }

  function avvisa(testo, avviso = false) {
    elementi.aiuto.textContent = testo;
    elementi.aiuto.classList.toggle('avviso', avviso);
  }

  async function copia(testo) {
    try { await navigator.clipboard.writeText(testo); return true; } catch { /* si prova alla vecchia maniera */ }
    const area = document.createElement('textarea');
    area.value = testo;
    area.setAttribute('readonly', '');
    area.className = 'nascosto';
    document.body.append(area);
    area.select();
    let riuscito = false;
    try { riuscito = document.execCommand('copy'); } catch { /* niente da fare */ }
    area.remove();
    return riuscito;
  }

  elementi.dedica.addEventListener('submit', async e => {
    e.preventDefault();
    const nome = nomeScritto();
    if (!nome) {
      avvisa('Scrivi prima un nome.', true);
      elementi.nome.focus();
      return;
    }
    const indirizzo = `${location.origin === 'null' ? 'file://' : location.origin}${location.pathname}#per=${encodeURIComponent(nome)}`;
    avvisa(await copia(indirizzo) ? `Link copiato: si apre con il nome ${nome}.` : `Copia questo indirizzo: ${indirizzo}`);
  });

  let rinvioNome = 0;
  elementi.nome.addEventListener('input', () => {
    if (elementi.aiuto.textContent !== AIUTO) avvisa(AIUTO);
    // Se l'augurio è già nella neve, si riscrive con il nome nuovo
    clearTimeout(rinvioNome);
    if (fase === 'augurio') rinvioNome = setTimeout(() => { if (fase === 'augurio') mostraAugurio(); }, 500);
  });
  const AIUTO = elementi.aiuto.textContent;
  addEventListener('hashchange', leggiNomeDalLink);

  /* ---------- 14. Avvio ---------- */
  elementi.audio.addEventListener('click', () => {
    muto = !muto;
    elementi.audio.setAttribute('aria-pressed', String(muto));
    if (nodi) nodi.volume.gain.setTargetAtTime(muto ? 0 : .85, audio.currentTime, .03);
  });

  // A pagina nascosta il carillon aspetta, poi riprende da dov'era
  document.addEventListener('visibilitychange', () => {
    if (!audio) return;
    if (document.hidden) audio.suspend().catch(() => {});
    else audio.resume().catch(() => {});
  });
  // Dopo una telefonata iOS lascia l'audio in pausa: basta un tocco qualsiasi
  addEventListener('pointerup', () => { if (audio && audio.state !== 'running') sbloccaAudio(); });

  ridotto.addEventListener('change', () => { spinta.x = spinta.v = 0; elementi.carillon.style.transform = ''; elementi.alone.style.transform = ''; preparaNeve(); scriviStato(); });

  leggiNomeDalLink();
  misura();
  let rinvioMisura = 0;
  new ResizeObserver(() => {
    const { width, height } = elementi.scena.getBoundingClientRect();
    if (Math.abs(width - vista.larghezza) < 1 && Math.abs(height - vista.altezza) < 1) return;
    clearTimeout(rinvioMisura);
    rinvioMisura = setTimeout(misura, 60);
  }).observe(elementi.scena);
  setInterval(programma, 25);
  requestAnimationFrame(fotogramma);
})();
