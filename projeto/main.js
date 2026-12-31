const { app, BrowserWindow, Menu, shell, ipcMain, net, dialog, globalShortcut, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');

/* ---------- Configuração salva ---------- */
const CFG_FILE = () => path.join(app.getPath('userData'), 'config.json');
let cfg = {};
const loadCfg = () => { try { cfg = JSON.parse(fs.readFileSync(CFG_FILE(), 'utf8')); } catch { cfg = {}; } };
const saveCfg = () => { try { fs.writeFileSync(CFG_FILE(), JSON.stringify(cfg)); } catch {} };

let janela = null, overlay = null;
const enviar = (canal, dado) => { if (janela && !janela.isDestroyed()) janela.webContents.send(canal, dado); };

/* ---------- PoB por link ---------- */
const PERMITIDOS = ['pobb.in', 'pastebin.com', 'poe.ninja', 'poe2.ninja'];
ipcMain.handle('pob-get', async (_e, url) => {
  const u = new URL(url);
  if (u.protocol !== 'https:' || !PERMITIDOS.includes(u.hostname.replace(/^www\./, ''))) throw new Error('link');
  const r = await net.fetch(u.toString());
  if (!r.ok) throw new Error('http ' + r.status);
  return await r.text();
});

/* ---------- Leitura do Client.txt (somente leitura) ---------- */
const CANDIDATOS = [
  'C:\\Program Files (x86)\\Grinding Gear Games\\Path of Exile 2\\logs\\Client.txt',
  'C:\\Program Files\\Grinding Gear Games\\Path of Exile 2\\logs\\Client.txt',
  'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Path of Exile 2\\logs\\Client.txt',
  'C:\\Program Files\\Steam\\steamapps\\common\\Path of Exile 2\\logs\\Client.txt',
  'D:\\SteamLibrary\\steamapps\\common\\Path of Exile 2\\logs\\Client.txt',
  'E:\\SteamLibrary\\steamapps\\common\\Path of Exile 2\\logs\\Client.txt',
  'D:\\Steam\\steamapps\\common\\Path of Exile 2\\logs\\Client.txt',
  'D:\\Path of Exile 2\\logs\\Client.txt',
  'C:\\Path of Exile 2\\logs\\Client.txt',
  'C:\\Program Files\\Epic Games\\PathOfExile2\\logs\\Client.txt',
  'D:\\Epic Games\\PathOfExile2\\logs\\Client.txt'
];
const RE_AREA = /\] : (?:You have entered|Você entrou em|Você entrou na|Você entrou no) (.+?)\.\s*$/;
const RE_LEVEL = /\] : (.+?) \(([^)]+)\) (?:is now level|.*?n[ií]vel|.*?niveau|.*?Stufe|.*?nivel) (\d+)/i;
const RE_SCENE = /\[SCENE\] Set Source \[(.+?)\]/;
const RE_PONTOS = /\] : You have received (\d+|an?) (.+?) Skill Points?\./;
const RE_HORA = /^(\d{4})\/(\d\d)\/(\d\d) (\d\d):(\d\d):(\d\d)/;
const horaDe = (l) => { const m = l.match(RE_HORA); return m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : Date.now(); };
const RE_GEN = /Generating level (\d+) area "([^"]+)"(?: with seed (\d+))?/;

let logPath = '', pos = 0, resto = '', timer = null;
const status = () => ({ type: 'status', ok: !!logPath, path: logPath });

function lerTrecho(p, inicio, fim) {
  const fd = fs.openSync(p, 'r');
  try {
    const buf = Buffer.alloc(fim - inicio);
    fs.readSync(fd, buf, 0, buf.length, inicio);
    return buf.toString('utf8');
  } finally { fs.closeSync(fd); }
}

function processarLinha(l) {
  let m;
  if ((m = l.match(RE_GEN))) enviar('log', { type: 'gen', level: +m[1], id: m[2], seed: m[3] ? +m[3] : null, t: horaDe(l) });
  else if ((m = l.match(RE_AREA))) enviar('log', { type: 'area', name: m[1] });
  else if ((m = l.match(RE_SCENE))) { if (!/^\((null|unknown)\)$/i.test(m[1])) enviar('log', { type: 'area', name: m[1] }); }
  else if ((m = l.match(RE_PONTOS))) enviar('log', { type: 'pontos', qtd: /^\d+$/.test(m[1]) ? +m[1] : 1, tipo: m[2] });
  else if ((m = l.match(RE_LEVEL))) enviar('log', { type: 'level', char: m[1], cls: m[2], level: +m[3] });
}

/* Histórico: lê o Client.txt inteiro (em pedaços, sem travar) para confirmar as áreas que você já jogou */
async function lerHistorico(p, fim) {
  const obs = {};
  let ult = null, resto = '', ini = 0;
  const PED = 8 * 1024 * 1024;
  try {
    while (ini < fim) {
      const ate = Math.min(fim, ini + PED);
      const partes = (resto + lerTrecho(p, ini, ate)).split(/\r?\n/);
      resto = partes.pop();
      for (const l of partes) {
        let m;
        if ((m = l.match(RE_GEN))) ult = { id: m[2], nivel: +m[1] };
        else if (ult && (m = l.match(RE_SCENE)) && !/^\((null|unknown)\)$/i.test(m[1])) { obs[ult.id] = { nivel: ult.nivel, nome: m[1] }; ult = null; }
      }
      ini = ate;
      await new Promise((ok) => setImmediate(ok));
    }
    enviar('log', { type: 'hist', obs });
  } catch { /* sem histórico: segue só com o que vier ao vivo */ }
}

function iniciarLog(p) {
  if (timer) clearInterval(timer);
  logPath = ''; pos = 0; resto = '';
  if (!p || !fs.existsSync(p)) { enviar('log', status()); return false; }
  logPath = p;
  const tam = fs.statSync(p).size;
  // Lê o final do arquivo para saber onde você está agora
  const ini = Math.max(0, tam - 512 * 1024);
  const linhas = lerTrecho(p, ini, tam).split(/\r?\n/);
  const init = { type: 'init' };
  for (const l of linhas) {
    let m;
    if ((m = l.match(RE_GEN))) { init.alvl = +m[1]; init.aid = m[2]; }
    else if ((m = l.match(RE_AREA))) init.area = m[1];
    else if ((m = l.match(RE_LEVEL))) { init.char = m[1]; init.level = +m[3]; }
  }
  pos = tam;
  enviar('log', status());
  enviar('log', init);
  lerHistorico(p, tam);
  timer = setInterval(() => {
    try {
      const t = fs.statSync(logPath).size;
      if (t < pos) { pos = 0; resto = ''; }
      if (t > pos) {
        const txt = resto + lerTrecho(logPath, pos, Math.min(t, pos + 4 * 1024 * 1024));
        pos = Math.min(t, pos + 4 * 1024 * 1024);
        const partes = txt.split(/\r?\n/);
        resto = partes.pop();
        partes.forEach(processarLinha);
      }
    } catch { /* arquivo ocupado; tenta de novo no próximo ciclo */ }
  }, 800);
  return true;
}

ipcMain.handle('log-status', () => status());
ipcMain.handle('pick-log', async () => {
  const r = await dialog.showOpenDialog(janela, {
    title: 'Escolha o Client.txt (pasta logs do Path of Exile 2)',
    properties: ['openFile'],
    filters: [{ name: 'Client.txt', extensions: ['txt'] }]
  });
  if (r.canceled || !r.filePaths[0]) return null;
  cfg.logPath = r.filePaths[0]; saveCfg();
  iniciarLog(cfg.logPath);
  return status();
});

/* ---------- Dados atualizáveis e página instalável ---------- */
const PAGE_FILE = () => path.join(app.getPath('userData'), 'pagina.html');
const BUNDLED = () => path.join(__dirname, 'Rush_PoE2.html');
const verOf = (txt) => { const m = String(txt).match(/<meta name="rush-version" content="([\d.]+)"/); return m ? m[1].split('.').map(Number) : [0]; };
const cmpVer = (a, b) => { for (let i = 0; i < 3; i++) { const d = (a[i] || 0) - (b[i] || 0); if (d) return d; } return 0; };
function paginaAtual() {
  try {
    if (fs.existsSync(PAGE_FILE())) {
      const inst = fs.readFileSync(PAGE_FILE(), 'utf8'), orig = fs.readFileSync(BUNDLED(), 'utf8');
      if (cmpVer(verOf(inst), verOf(orig)) >= 0) return PAGE_FILE();
    }
  } catch {}
  return BUNDLED();
}
ipcMain.handle('install-page', async () => {
  const r = await dialog.showOpenDialog(janela, { title: 'Escolha o arquivo de atualização (Rush_PoE2.html)', properties: ['openFile'], filters: [{ name: 'Página', extensions: ['html'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  const txt = fs.readFileSync(r.filePaths[0], 'utf8');
  if (!/<title>Rush PoE 2<\/title>/.test(txt) || !/rush-version/.test(txt)) return { err: 'Esse arquivo não é uma atualização do Rush PoE 2.' };
  if (cmpVer(verOf(txt), verOf(fs.readFileSync(BUNDLED(), 'utf8'))) < 0) return { err: 'Esse arquivo é mais antigo que o programa instalado.' };
  fs.writeFileSync(PAGE_FILE(), txt);
  if (overlay && !overlay.isDestroyed()) overlay.loadFile(paginaAtual(), { hash: 'overlay' });
  return { ok: true };
});
/* ---------- Atualização automática pelo GitHub (Astaroth213/rush-poe2) ---------- */
// O programa baixa do ramo "liberado", que o GitHub só atualiza depois que a verificação automática passa.
const REPO_BASE = 'https://raw.githubusercontent.com/Astaroth213/rush-poe2/';
let REPO_RAW = REPO_BASE + 'liberado/';
let ultimaVerificacao = null;
async function procurarAtualizacao(manual) {
  try {
    let r = await net.fetch(REPO_BASE + 'liberado/versao.json?t=' + Date.now(), { cache: 'no-store' });
    REPO_RAW = REPO_BASE + 'liberado/';
    if (r.status === 404) { r = await net.fetch(REPO_BASE + 'main/versao.json?t=' + Date.now(), { cache: 'no-store' }); REPO_RAW = REPO_BASE + 'main/'; }
    if (!r.ok) throw new Error('http ' + r.status);
    const info = await r.json();
    const remota = String(info.version || '').split('.').map(Number);
    const atual = verOf(fs.readFileSync(paginaAtual(), 'utf8'));
    ultimaVerificacao = new Date().toISOString();
    if (cmpVer(remota, atual) <= 0) return { ok: true, atual: atual.join('.'), nova: false };
    const p = await net.fetch(REPO_RAW + 'Rush_PoE2.html?t=' + Date.now(), { cache: 'no-store' });
    if (!p.ok) throw new Error('http ' + p.status);
    const txt = await p.text();
    if (txt.length > 15 * 1024 * 1024 || !/<title>Rush PoE 2<\/title>/.test(txt) || cmpVer(verOf(txt), remota) !== 0) throw new Error('arquivo inválido');
    fs.writeFileSync(PAGE_FILE(), txt);
    const res = { ok: true, nova: true, version: info.version, notas: Array.isArray(info.notas) ? info.notas.slice(0, 12) : [], exe: info.exe_minimo || '' };
    enviar('page-updated', res);
    if (overlay && !overlay.isDestroyed()) overlay.loadFile(paginaAtual(), { hash: 'overlay' });
    return res;
  } catch (e) {
    if (manual) return { ok: false, erro: String(e.message || e) };
    return null;
  }
}
ipcMain.handle('check-update', () => procurarAtualizacao(true));

ipcMain.on('page-custom', (e) => { e.returnValue = paginaAtual() === PAGE_FILE(); });
ipcMain.handle('reset-page', () => { try { fs.unlinkSync(PAGE_FILE()); } catch {} if (overlay && !overlay.isDestroyed()) overlay.loadFile(paginaAtual(), { hash: 'overlay' }); return true; });



/* ---------- Filtro de itens: grava na pasta do jogo (Documentos\My Games\Path of Exile 2) ---------- */

/* ===== Envio seguro do relatório =====
   A chave (token do GitHub com permissão só de abrir Issues no Rush-PoE2) fica guardada só neste PC,
   criptografada pelo Windows (safeStorage). A página nunca recebe a chave de volta: só sabe se ela existe.
   O envio vai sempre para o mesmo lugar: issues do Astaroth213/Rush-PoE2. */
const TOKEN_FILE = () => path.join(app.getPath('userData'), 'chave-relatorio.bin');
function lerToken() {
  try { const b = fs.readFileSync(TOKEN_FILE()); return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(b) : null; } catch { return null; }
}
ipcMain.handle('token-status', () => ({ ok: !!lerToken() }));
ipcMain.handle('token-set', (_e, t) => {
  t = String(t || '').trim();
  if (!/^(github_pat_[A-Za-z0-9_]{20,}|ghp_[A-Za-z0-9]{30,})$/.test(t)) return { ok: false, erro: 'Isso não parece uma chave do GitHub (começa com github_pat_).' };
  if (!safeStorage.isEncryptionAvailable()) return { ok: false, erro: 'O Windows não liberou a criptografia para guardar a chave.' };
  fs.writeFileSync(TOKEN_FILE(), safeStorage.encryptString(t));
  return { ok: true };
});
ipcMain.handle('token-clear', () => { try { fs.unlinkSync(TOKEN_FILE()); } catch {} return { ok: true }; });
ipcMain.handle('report-send', async (_e, rel) => {
  const t = lerToken();
  if (!t) return { ok: false, erro: 'sem chave' };
  const json = JSON.stringify(rel || {});
  if (json.length > 60000) return { ok: false, erro: 'relatório grande demais' };
  const corpo = 'Relatório automático do Rush PoE 2. O GitHub aplica sozinho.\n\n```json\n' + json + '\n```';
  try {
    const r = await net.fetch('https://api.github.com/repos/Astaroth213/Rush-PoE2/issues', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + t, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json', 'User-Agent': 'Rush-PoE2/' + app.getVersion() },
      body: JSON.stringify({ title: 'Relatório Rush PoE 2', body: corpo, labels: ['relatorio'] })
    });
    if (r.status === 401 || r.status === 403) return { ok: false, erro: 'A chave não foi aceita pelo GitHub (pode ter vencido ou estar sem a permissão Issues).' };
    if (!r.ok) return { ok: false, erro: 'GitHub respondeu ' + r.status };
    const d = await r.json();
    return { ok: true, numero: d.number, url: d.html_url };
  } catch (e) { return { ok: false, erro: 'Sem internet agora.' }; }
});

ipcMain.handle('save-filter', async (_e, nome, texto) => {
  try {
    if (!/^[A-Za-z0-9 _-]{1,40}$/.test(String(nome))) throw new Error('nome inválido');
    if (typeof texto !== 'string' || texto.length < 1000 || texto.length > 8 * 1024 * 1024) throw new Error('filtro inválido');
    const pasta = path.join(app.getPath('documents'), 'My Games', 'Path of Exile 2');
    fs.mkdirSync(pasta, { recursive: true });
    const arq = path.join(pasta, nome + '.filter');
    fs.writeFileSync(arq, texto, 'utf8');
    return { ok: true, path: arq };
  } catch (err) { return { ok: false, erro: String(err.message || err) }; }
});

/* ---------- Gravar um arquivo .build na pasta do Planejador de Build do jogo ---------- */
ipcMain.handle('save-build', async (_e, nome, texto) => {
  try {
    nome = String(nome || '').replace(/[^A-Za-z0-9 _.-]/g, '').trim().slice(0, 80);
    if (!nome) throw new Error('nome inválido');
    if (typeof texto !== 'string' || texto.length > 4 * 1024 * 1024) throw new Error('arquivo inválido');
    const j = JSON.parse(texto);
    if (!j || typeof j !== 'object' || (!Array.isArray(j.passives) && !Array.isArray(j.skills))) throw new Error('não é um .build');
    const pasta = path.join(app.getPath('documents'), 'My Games', 'Path of Exile 2', 'BuildPlanner');
    fs.mkdirSync(pasta, { recursive: true });
    const arq = path.join(pasta, nome + '.build');
    fs.writeFileSync(arq, texto, 'utf8');
    return { ok: true, path: arq };
  } catch (err) { return { ok: false, erro: String(err.message || err) }; }
});

/* ---------- Instalar a versão nova do programa ---------- */
const INST_URL = 'https://github.com/Astaroth213/Rush-PoE2/releases/latest/download/Rush-PoE-2-Instalador.exe';
ipcMain.on('app-version', (e) => { e.returnValue = app.getVersion(); });
ipcMain.handle('install-update', async (e, silencioso) => {
  try {
    const os = require('os');
    const r = await net.fetch(INST_URL, { cache: 'no-store' });
    if (!r.ok) throw new Error('http ' + r.status);
    const total = +r.headers.get('content-length') || 0;
    const destino = path.join(os.tmpdir(), 'Rush-PoE-2-Instalador.exe');
    const out = fs.createWriteStream(destino);
    const leitor = r.body.getReader();
    let got = 0, ultimo = 0;
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) break;
      got += value.length;
      if (!out.write(Buffer.from(value))) await new Promise((ok) => out.once('drain', ok));
      if (got - ultimo > 512 * 1024) { ultimo = got; e.sender.send('inst-prog', { got, total }); }
    }
    await new Promise((ok, falha) => out.end((err) => (err ? falha(err) : ok())));
    if (got < 10 * 1024 * 1024 || (total && got !== total)) throw new Error('download incompleto');
    const { spawn } = require('child_process');
    // silencioso: instala sem perguntar nada e abre o programa de novo no fim
    spawn(destino, silencioso ? ['/S', '--force-run'] : [], { detached: true, stdio: 'ignore' }).unref();
    setTimeout(() => app.quit(), 800);
    return { ok: true };
  } catch (err) {
    return { ok: false, erro: String(err.message || err) };
  }
});

/* ---------- Overlay ---------- */
function alternarOverlay() {
  if (overlay && !overlay.isDestroyed()) { overlay.close(); return; }
  const b = cfg.ov || { width: 420, height: 310 };
  overlay = new BrowserWindow({
    ...b, minWidth: 300, minHeight: 170,
    frame: false, alwaysOnTop: true, skipTaskbar: true, resizable: true,
    backgroundColor: '#141110', title: 'Rush PoE 2 - Overlay',
    webPreferences: { contextIsolation: true, nodeIntegration: false, preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false }
  });
  overlay.setAlwaysOnTop(true, 'screen-saver');
  aplicarOv();
  overlay.loadFile(paginaAtual(), { hash: 'overlay' });
  const guardar = () => { if (overlay && !overlay.isDestroyed()) { cfg.ov = overlay.getBounds(); saveCfg(); } };
  overlay.on('moved', guardar);
  overlay.on('resized', guardar);
  overlay.on('closed', () => { overlay = null; });
}
function aplicarOv() {
  if (!overlay || overlay.isDestroyed()) return;
  const op = typeof cfg.ovOp === 'number' ? Math.min(1, Math.max(0.3, cfg.ovOp)) : 0.92;
  overlay.setOpacity(op);
  overlay.setIgnoreMouseEvents(!!cfg.ovCt, { forward: true });
}
ipcMain.handle('overlay-opts', (_e, o) => {
  if (o && typeof o.op === 'number') cfg.ovOp = o.op;
  if (o && typeof o.ct === 'boolean') cfg.ovCt = o.ct;
  saveCfg(); aplicarOv(); return { op: cfg.ovOp, ct: !!cfg.ovCt };
});
ipcMain.handle('overlay-get', () => ({ op: typeof cfg.ovOp === 'number' ? cfg.ovOp : 0.92, ct: !!cfg.ovCt }));
function alternarClique() { cfg.ovCt = !cfg.ovCt; saveCfg(); aplicarOv(); enviar('ov-ct', cfg.ovCt); }
ipcMain.handle('toggle-overlay', () => alternarOverlay());
ipcMain.handle('cmd', (_e, c) => enviar('cmd', c));

/* ---------- Janela principal ---------- */
function criarJanela() {
  janela = new BrowserWindow({
    width: 1280, height: 860, minWidth: 420,
    title: 'Rush PoE 2', backgroundColor: '#141110',
    icon: path.join(__dirname, 'icon.ico'), autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false }
  });
  janela.loadFile(paginaAtual());
  janela.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  janela.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) { e.preventDefault(); shell.openExternal(url); } });
  janela.webContents.once('did-finish-load', () => { setTimeout(() => procurarAtualizacao(false), 3000); setInterval(() => procurarAtualizacao(false), 6 * 60 * 60 * 1000); });
  janela.webContents.on('did-finish-load', () => {
    const p = cfg.logPath && fs.existsSync(cfg.logPath) ? cfg.logPath : CANDIDATOS.find((c) => fs.existsSync(c));
    if (p && p !== cfg.logPath) { cfg.logPath = p; saveCfg(); }
    iniciarLog(p);
  });
  janela.on('closed', () => { janela = null; if (overlay && !overlay.isDestroyed()) overlay.close(); });
}

Menu.setApplicationMenu(null);
app.whenReady().then(() => {
  loadCfg();
  criarJanela();
  // Atalhos: controlam só este programa, não enviam nada para o jogo
  globalShortcut.register('Control+Shift+Right', () => enviar('cmd', 'next'));
  globalShortcut.register('Control+Shift+Left', () => enviar('cmd', 'prev'));
  globalShortcut.register('Control+Shift+O', () => alternarOverlay());
  globalShortcut.register('Control+Shift+T', () => alternarClique());
});
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => app.quit());
