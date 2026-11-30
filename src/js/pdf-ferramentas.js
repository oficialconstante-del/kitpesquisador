/* Studio PDF: interface das ferramentas. Cada card abre um estúdio em tela cheia, com pré-visualização das
   páginas à esquerda e as opções à direita. Tudo roda no navegador (pdf-lib e PDF.js); nenhum arquivo é enviado.
   A lógica de cada operação está em pdf-nucleo.js. */
(function () {
  const N = window.KPPdfNucleo;
  if (!N) return;
  const $ = (s, r = document) => r.querySelector(s);
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const seq = (a, b) => Array.from({ length: b - a + 1 }, (_, k) => a + k);

  // ---------- Bibliotecas (carregadas só quando necessárias) ----------
  let pLib = null, pJs = null;
  const lib = () => pLib || (pLib = new Promise((ok, no) => {
    if (window.PDFLib) return ok(window.PDFLib);
    const s = document.createElement("script");
    s.src = "/vendor/pdf-lib.min.js";
    s.onload = () => ok(window.PDFLib);
    s.onerror = () => { pLib = null; no(new Error("Não foi possível carregar a biblioteca de PDF. Verifique a conexão.")); };
    document.head.appendChild(s);
  }));
  const pdfjs = () => pJs || (pJs = import("/vendor/pdfjs/pdf.min.mjs").then((m) => { m.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs/pdf.worker.min.mjs"; return m; }).catch(() => { pJs = null; throw new Error("Não foi possível carregar o leitor de PDF. Verifique a conexão."); }));

  // ---------- Miniaturas (fila limitada, cache e carga preguiçosa) ----------
  let livre = 3; const espera = [];
  const pegar = () => new Promise((r) => (livre > 0 ? (livre--, r()) : espera.push(r)));
  const soltar = () => { const p = espera.shift(); if (p) p(); else livre++; };
  const cacheT = new Map();
  const docDe = (a) => a.docP || (a.docP = pdfjs().then((js) => js.getDocument({ data: a.buf.slice(), standardFontDataUrl: "/vendor/pdfjs/standard_fonts/" }).promise));
  function miniatura(a, n, larg) {
    const k = `${a.id}:${n}:${larg}`;
    if (!cacheT.has(k)) cacheT.set(k, (async () => {
      await pegar();
      try {
        const pag = await (await docDe(a)).getPage(n + 1);
        const v0 = pag.getViewport({ scale: 1 }), vp = pag.getViewport({ scale: larg / v0.width });
        const cv = document.createElement("canvas"); cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height);
        const cx = cv.getContext("2d"); cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
        await pag.render({ canvasContext: cx, viewport: vp, background: "#ffffff" }).promise;
        pag.cleanup();
        return { url: cv.toDataURL("image/jpeg", 0.78), w: v0.width, h: v0.height };
      } finally { soltar(); }
    })());
    return cacheT.get(k);
  }
  const io = "IntersectionObserver" in window ? new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { io.unobserve(e.target); if (e.target._carregar) e.target._carregar(); } }), { rootMargin: "400px" }) : null;
  const preguica = (nodo, fn) => { nodo._carregar = fn; if (io) io.observe(nodo); else fn(); };

  // ---------- Estado ----------
  const S = { id: null, arq: [], sel: new Set(), o: {}, rot: {}, org: null, previa: 0, saidas: null, ocupado: false, zoom: 9, uid: 0, sobre: null };
  let raiz, palco, lateral, opcoesEl, resumoEl, statusEl, acaoBtn, tituloEl, entrada, cardAntes = null;
  const F = () => FERR[S.id];
  const total = () => (S.arq[0] ? S.arq[0].paginas : 0);
  const base = () => N.nomeBase(S.arq[0] ? S.arq[0].file.name : "arquivo");
  const pdf = (nome, dados) => ({ nome, dados, mime: "application/pdf" });

  function compactar(idx) {
    const v = [...idx].sort((a, b) => a - b), partes = [];
    for (let i = 0; i < v.length; i++) {
      let j = i; while (j + 1 < v.length && v[j + 1] === v[j] + 1) j++;
      partes.push(j > i ? `${v[i] + 1}-${v[j] + 1}` : String(v[i] + 1)); i = j;
    }
    return partes.join(", ");
  }
  const pl = (n, s, p) => `${n} ${n === 1 ? s : p}`;

  // ---------- Peças de interface ----------
  const seg = (k, itens) => `<div class="est-seg" role="group">${itens.map(([v, t]) => `<button type="button" data-seg="${k}" data-v="${v}" class="${String(S.o[k]) === String(v) ? "on" : ""}">${t}</button>`).join("")}</div>`;
  const campo = (rot, ctl, dica) => `<div class="est-campo"><label>${rot}</label>${ctl}${dica ? `<small>${dica}</small>` : ""}</div>`;
  const numero = (k, v, min, max, passo) => `<input type="number" data-k="${k}" value="${v}" min="${min}"${max != null ? ` max="${max}"` : ""} step="${passo || 1}">`;
  const faixa = (k, v, min, max, passo, un) => `<div class="est-faixa-ctl"><input type="range" data-k="${k}" value="${v}" min="${min}" max="${max}" step="${passo || 1}"><output data-saida="${k}" data-un="${un || ""}">${v}${un || ""}</output></div>`;
  const botao = (acao, t, cls) => `<button type="button" class="est-b ${cls || ""}" data-acao="${acao}">${t}</button>`;

  function barra(esq, dir) {
    const b = el("div", "est-barra"); const e = el("div", "est-barra-esq"); const d = el("div", "est-barra-dir");
    if (typeof esq === "string") e.textContent = esq; else if (esq) e.appendChild(esq);
    (dir || []).forEach((x) => d.appendChild(x));
    b.append(e, d); return b;
  }
  const mini = (t, rot, fn, off) => { const b = el("button", "est-mini", t); b.type = "button"; b.title = rot; b.setAttribute("aria-label", rot); b.disabled = !!off; b.addEventListener("click", (e) => { e.stopPropagation(); fn(); }); return b; };
  const txtBtn = (t, fn, cls) => { const b = el("button", "est-b " + (cls || ""), t); b.type = "button"; b.addEventListener("click", fn); return b; };
  function zoomCtl(grade) {
    const w = el("label", "est-zoom"); w.append(el("span", "", "Tamanho"));
    const r = el("input"); r.type = "range"; r.min = 6; r.max = 16; r.step = 0.5; r.value = S.zoom; r.setAttribute("aria-label", "Tamanho das miniaturas");
    r.addEventListener("input", () => { S.zoom = Number(r.value); grade.style.setProperty("--pg", S.zoom + "rem"); });
    w.appendChild(r); return w;
  }

  // Célula de página com miniatura preguiçosa.
  function celula(a, i, larg) {
    const b = el("div", "est-pg"); b.dataset.i = i;
    const cx = el("div", "est-pg-img"); const im = el("img"); im.alt = `Página ${i + 1}`; im.draggable = false; cx.appendChild(im);
    b.append(cx, el("span", "est-pg-n", String(i + 1)));
    preguica(b, () => miniatura(a, i, larg || 240).then((m) => { im.onload = () => aplicarRot(b); im.src = m.url; cx.classList.add("pronto"); }).catch(() => cx.classList.add("erro")));
    return b;
  }
  function aplicarRot(b) {
    const im = $("img", b), g = Number(b.dataset.rot || 0);
    if (!im) return;
    let k = 1;
    if (g % 180 !== 0) { const cx = $(".est-pg-img", b); k = Math.min(1, cx.clientWidth / (im.clientHeight || 1), cx.clientHeight / (im.clientWidth || 1)); }
    im.style.transform = g ? `rotate(${g}deg) scale(${k})` : "";
  }

  // ---------- Palco: estados ----------
  function palcoVazio() {
    const f = F(), multi = f.multi, img = f.aceita === "img";
    const z = el("button", "est-vazio"); z.type = "button";
    z.innerHTML = `<span class="est-vazio-ic" aria-hidden="true">${img ? "▣" : "⇪"}</span><strong>${img ? (multi ? "Selecionar imagens" : "Selecionar imagem") : (multi ? "Selecionar arquivos PDF" : "Selecionar arquivo PDF")}</strong><span>ou solte ${multi ? "os arquivos" : "o arquivo"} aqui</span><small>Seus arquivos ficam no seu computador. Nada é enviado.</small>`;
    z.addEventListener("click", () => entrada.click());
    palco.replaceChildren(z);
  }

  function palcoArquivos() { // juntar e JPG para PDF
    const f = F(), img = f.aceita === "img", wrap = el("div", "est-arquivos");
    wrap.appendChild(barra(pl(S.arq.length, img ? "imagem" : "arquivo", img ? "imagens" : "arquivos"), [txtBtn("+ Adicionar", () => entrada.click(), "est-b-sec")]));
    const lista = el("div", "est-lista");
    S.arq.forEach((a, i) => {
      const c = el("div", "est-arq"); c.dataset.rot = a.rot || 0;
      const cx = el("div", "est-pg-img"); const im = el("img"); im.alt = ""; cx.appendChild(im);
      if (img) { im.src = a.url; im.onload = () => { cx.classList.add("pronto"); aplicarRot(c); }; }
      else preguica(c, () => miniatura(a, 0, 200).then((m) => { im.src = m.url; cx.classList.add("pronto"); }).catch(() => {}));
      const info = el("div", "est-arq-info"); info.append(el("strong", "", a.file.name), el("span", "", [N.formatarTamanho(a.file.size), a.paginas ? pl(a.paginas, "página", "páginas") : ""].filter(Boolean).join(" · ")));
      const ac = el("div", "est-arq-ac");
      ac.append(mini("◀", "Mover para antes", () => mover(i, -1), i === 0), mini("▶", "Mover para depois", () => mover(i, 1), i === S.arq.length - 1));
      if (img) ac.append(mini("⟳", "Girar 90°", () => { a.rot = ((a.rot || 0) + 90) % 360; c.dataset.rot = a.rot; aplicarRot(c); }));
      ac.append(mini("✕", "Remover", () => { S.arq.splice(i, 1); aoMudarArquivos(); }));
      c.append(el("span", "est-arq-n", String(i + 1)), cx, info, ac); lista.appendChild(c);
    });
    wrap.appendChild(lista); palco.replaceChildren(wrap);
  }
  function mover(i, d) { const [a] = S.arq.splice(i, 1); S.arq.splice(i + d, 0, a); palcoArquivos(); }

  // Grade de páginas selecionáveis (remover, extrair, girar, PDF para JPG).
  function palcoSelecao(opc) {
    const a = S.arq[0], g = el("div", "est-grade"); g.style.setProperty("--pg", S.zoom + "rem");
    const mkq = (t, fn) => txtBtn(t, () => { fn(); sincronizarTexto(); marcarSel(); }, "est-b-sec");
    const t = total(), todos = seq(0, t - 1);
    const rapidos = [mkq("Todas", () => { S.sel = new Set(todos); }), mkq("Nenhuma", () => { S.sel = new Set(); }), mkq("Inverter", () => { S.sel = new Set(todos.filter((i) => !S.sel.has(i))); }), mkq("Pares", () => { S.sel = new Set(todos.filter((i) => i % 2 === 1)); }), mkq("Ímpares", () => { S.sel = new Set(todos.filter((i) => i % 2 === 0)); })];
    const info = el("span", "", ""); info.id = "est-contagem";
    for (let i = 0; i < t; i++) {
      const c = celula(a, i); c.tabIndex = 0; c.setAttribute("role", "checkbox");
      c.appendChild(el("span", "est-check", "✓"));
      c.dataset.rot = S.rot[i] || 0;
      const alt = () => { if (S.sel.has(i)) S.sel.delete(i); else S.sel.add(i); sincronizarTexto(); marcarSel(); };
      c.addEventListener("click", alt);
      c.addEventListener("keydown", (e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); alt(); } });
      if (opc && opc.girar) c.appendChild(mini("⟳", "Girar esta página", () => { S.rot[i] = ((S.rot[i] || 0) + 90) % 360; c.dataset.rot = S.rot[i]; aplicarRot(c); atualizarResumo(); }));
      g.appendChild(c);
    }
    palco.replaceChildren(barra(info, [...rapidos, zoomCtl(g)]), g); marcarSel();
  }
  function marcarSel() {
    palco.querySelectorAll(".est-pg[data-i]").forEach((c) => { const on = S.sel.has(Number(c.dataset.i)); c.classList.toggle("sel", on); c.setAttribute("aria-checked", on); });
    const n = S.sel.size, e = $("#est-contagem");
    if (e) e.textContent = n ? `${pl(n, "página selecionada", "páginas selecionadas")} de ${total()}` : `Clique nas páginas para selecioná-las (${pl(total(), "página", "páginas")})`;
    atualizarResumo();
  }
  function sincronizarTexto() { const t = $("[data-k=texto]", lateral); if (t) { t.value = compactar(S.sel); t.classList.remove("invalido"); } }

  function palcoOrganizar() {
    const a = S.arq[0], o = S.org, g = el("div", "est-grade"); g.style.setProperty("--pg", S.zoom + "rem");
    const redes = () => palcoOrganizar();
    o.forEach((it, k) => {
      const c = celula(a, it.origem); c.dataset.rot = it.rot; if (it.dup) c.classList.add("dup");
      const bar = el("div", "est-pg-ac");
      bar.append(mini("◀", "Mover para a esquerda", () => { [o[k - 1], o[k]] = [o[k], o[k - 1]]; redes(); }, k === 0),
        mini("⟳", "Girar 90°", () => { it.rot = (it.rot + 90) % 360; c.dataset.rot = it.rot; aplicarRot(c); }),
        mini("⧉", "Duplicar página", () => { o.splice(k + 1, 0, { origem: it.origem, rot: it.rot, dup: true }); redes(); }),
        mini("✕", "Descartar página", () => { o.splice(k, 1); redes(); }, o.length === 1),
        mini("▶", "Mover para a direita", () => { [o[k + 1], o[k]] = [o[k], o[k + 1]]; redes(); }, k === o.length - 1));
      c.appendChild(bar); g.appendChild(c);
    });
    palco.replaceChildren(barra(pl(o.length, "página no resultado", "páginas no resultado") + ` (original: ${total()})`, [zoomCtl(g)]), g);
    atualizarResumo();
  }

  function gruposDividir() {
    const t = total(), o = S.o;
    if (o.modo === "paginas") return { grupos: seq(0, t - 1).map((i) => [i]) };
    if (o.modo === "tamanho") return N.gruposDeN(o.n, t);
    const gs = [];
    for (const [k, f] of o.faixas.entries()) {
      const de = Math.floor(f.de), ate = Math.floor(f.ate);
      if (!(de >= 1 && ate >= de && ate <= t)) return { erro: `Intervalo ${k + 1}: use páginas de 1 a ${t}, com "de" menor ou igual a "até".` };
      gs.push(seq(de - 1, ate - 1));
    }
    return o.juntar ? { grupos: [[...new Set(gs.flat())].sort((x, y) => x - y)] } : { grupos: gs };
  }
  function palcoDividir() {
    const r = gruposDividir(), a = S.arq[0], wrap = el("div", "est-divisao");
    if (r.erro) { wrap.appendChild(el("p", "est-aviso", r.erro)); palco.replaceChildren(wrap); atualizarResumo(); return; }
    wrap.appendChild(barra(`${pl(r.grupos.length, "arquivo será gerado", "arquivos serão gerados")} a partir de ${pl(total(), "página", "páginas")}`));
    const lim = 60;
    r.grupos.slice(0, lim).forEach((gr, k) => {
      const box = el("section", "est-grupo"); box.appendChild(el("h4", "", `Arquivo ${k + 1}`));
      const linha = el("div", "est-grupo-linha");
      const mk = (i) => { const c = celula(a, i, 180); c.classList.add("est-pg-peq"); return c; };
      linha.appendChild(mk(gr[0]));
      if (gr.length > 2) linha.appendChild(el("span", "est-reticencias", "…"));
      if (gr.length > 1) linha.appendChild(mk(gr[gr.length - 1]));
      box.append(linha, el("small", "", gr.length === 1 ? `Página ${gr[0] + 1}` : `${pl(gr.length, "página", "páginas")} (${compactar(gr)})`));
      wrap.appendChild(box);
    });
    if (r.grupos.length > lim) wrap.appendChild(el("p", "est-aviso", `Mostrando os ${lim} primeiros de ${r.grupos.length} arquivos. Todos serão gerados.`));
    palco.replaceChildren(wrap); atualizarResumo();
  }

  // Pré-visualização de uma página com sobreposição (numerar, marca d'água e recorte).
  async function palcoPrevia() {
    const a = S.arq[0], t = total(); S.previa = Math.min(Math.max(0, S.previa), t - 1);
    const wrap = el("div", "est-previa");
    const nav = el("div", "est-previa-nav");
    nav.append(mini("◀", "Página anterior", () => { S.previa--; palcoPrevia(); }, S.previa === 0), el("span", "", `Página ${S.previa + 1} de ${t}`), mini("▶", "Próxima página", () => { S.previa++; palcoPrevia(); }, S.previa === t - 1));
    const folha = el("div", "est-folha"); folha.innerHTML = '<span class="est-carregando">Carregando…</span>';
    wrap.append(nav, folha); palco.replaceChildren(wrap);
    S.sobre = null;
    const idx = S.previa;
    try {
      const m = await miniatura(a, idx, 760);
      if (S.previa !== idx || !folha.isConnected) return;
      folha.style.aspectRatio = `${m.w} / ${m.h}`;
      const im = el("img"); im.src = m.url; im.alt = ""; const ov = el("div", "est-overlay");
      folha.replaceChildren(im, ov); S.sobre = { ov, w: m.w, h: m.h, idx }; desenharSobre();
    } catch (e) { folha.textContent = "Não foi possível mostrar a página."; }
  }
  const t2 = (f, n, tot) => (f === "pagina" ? `Página ${n}` : f === "de" ? `${n} de ${tot}` : f === "pagina-de" ? `Página ${n} de ${tot}` : String(n));
  function desenharSobre() {
    if (!S.sobre || !S.sobre.ov.isConnected) return;
    const { ov, w, h, idx } = S.sobre, o = S.o; ov.replaceChildren();
    if (S.id === "numerar") {
      const primeira = Math.max(1, Math.floor(o.primeira) || 1);
      if (idx + 1 < primeira) { ov.appendChild(el("span", "est-sem-num", "Esta página não será numerada")); return; }
      const ini = Number.isFinite(o.inicio) ? o.inicio : 1, n = ini + (idx + 1 - primeira), tt = t2(o.formato, n, ini + total() - primeira);
      const [v, hh] = o.pos.split("-"), sp = el("span", "est-num", tt), pt = Number(o.tam) || 11;
      sp.style.fontSize = `${(pt / w * 100).toFixed(3)}cqw`;
      sp.style[v === "topo" ? "top" : "bottom"] = `${(28 / h * 100).toFixed(2)}%`;
      if (hh === "centro") { sp.style.left = "50%"; sp.style.transform = "translateX(-50%)"; } else sp.style[hh === "esquerda" ? "left" : "right"] = `${(28 / w * 100).toFixed(2)}%`;
      ov.appendChild(sp);
    } else if (S.id === "marca") {
      const sp = el("span", "est-marca", o.texto || ""); sp.style.fontSize = `${((Number(o.tam) || 60) / w * 100).toFixed(3)}cqw`;
      sp.style.color = `rgb(${o.cor})`; sp.style.opacity = o.opac / 100; sp.style.transform = `translate(-50%, -50%) rotate(${-o.ang}deg)`;
      ov.appendChild(sp);
    } else if (S.id === "recortar") {
      const mm = (v) => Math.max(0, Number(v) || 0), hm = h / 72 * 25.4, wm = w / 72 * 25.4;
      const lado = (cls, st) => { const d = el("div", "est-corte " + cls); Object.assign(d.style, st); ov.appendChild(d); };
      lado("t", { top: 0, left: 0, right: 0, height: Math.min(100, mm(o.topo) / hm * 100) + "%" });
      lado("b", { bottom: 0, left: 0, right: 0, height: Math.min(100, mm(o.base) / hm * 100) + "%" });
      lado("e", { left: 0, top: 0, bottom: 0, width: Math.min(100, mm(o.esq) / wm * 100) + "%" });
      lado("d", { right: 0, top: 0, bottom: 0, width: Math.min(100, mm(o.dir) / wm * 100) + "%" });
    }
  }

  function atualizarPalco() {
    if (S.saidas) return;
    const f = F();
    if (!S.arq.length) return palcoVazio();
    if (f.estagio === "custom") return f.palco();
    if (f.estagio === "arquivos") return palcoArquivos();
    if (f.estagio === "selecao") return palcoSelecao(f);
    if (f.estagio === "organizar") return palcoOrganizar();
    if (f.estagio === "dividir") return palcoDividir();
    if (f.estagio === "previa") return S.sobre && palco.querySelector(".est-previa") ? desenharSobre() : palcoPrevia();
  }

  // ---------- Ferramentas ----------
  const MARCAS = [["128,128,128", "Cinza"], ["200,30,30", "Vermelho"], ["30,70,160", "Azul"], ["0,0,0", "Preto"]];
  const FERR = {
    juntar: {
      aceita: "pdf", multi: true, estagio: "arquivos", rotulo: "Juntar PDFs",
      padrao: () => ({ nome: "juntado" }),
      opcoes: () => `<p class="est-dica">Use ◀ ▶ para definir a ordem. Os PDFs serão unidos nessa sequência.</p>` + campo("Nome do arquivo", `<input type="text" data-k="nome" value="${esc(S.o.nome)}" maxlength="60">`),
      resumo: () => (S.arq.length < 2 ? "Adicione ao menos 2 PDFs." : `${pl(S.arq.length, "arquivo", "arquivos")}, ${pl(S.arq.reduce((s, a) => s + a.paginas, 0), "página", "páginas")} no total.`),
      valido: () => (S.arq.length < 2 ? "Adicione ao menos 2 PDFs." : ""),
      aoMudar: () => false,
      async executar(c) { return [pdf(`${N.nomeBase(S.o.nome || "juntado")}.pdf`, await N.juntar(c.L, S.arq.map((a) => a.buf)))]; },
    },
    dividir: {
      aceita: "pdf", estagio: "dividir", rotulo: "Dividir PDF",
      padrao: () => ({ modo: "intervalos", faixas: [{ de: 1, ate: total() }], juntar: false, n: 5 }),
      opcoes() {
        const o = S.o;
        let h = seg("modo", [["intervalos", "Intervalos"], ["paginas", "Páginas"], ["tamanho", "Tamanho"]]);
        if (o.modo === "intervalos") {
          h += `<div class="est-faixas">${o.faixas.map((f, i) => `<div class="est-faixa-lin" data-i="${i}"><strong>Intervalo ${i + 1}</strong><label>de<input type="number" data-fx="de" min="1" value="${f.de}"></label><label>até<input type="number" data-fx="ate" min="1" value="${f.ate}"></label>${o.faixas.length > 1 ? `<button type="button" class="est-mini" data-acao="rmfaixa" data-i="${i}" aria-label="Remover intervalo ${i + 1}">✕</button>` : ""}</div>`).join("")}</div>`;
          h += botao("addfaixa", "+ Adicionar intervalo", "est-b-sec est-b-bloco");
          h += `<label class="est-check-l"><input type="checkbox" data-k="juntar"${o.juntar ? " checked" : ""}> Unir todos os intervalos em um só PDF</label>`;
        } else if (o.modo === "paginas") h += `<p class="est-dica">Cada página do PDF vira um arquivo separado (${pl(total(), "arquivo", "arquivos")}).</p>`;
        else h += campo("Páginas por arquivo", numero("n", o.n, 1, total())) + `<p class="est-dica">Ex.: com 5, um PDF de 12 páginas gera arquivos com 5, 5 e 2 páginas.</p>`;
        return h;
      },
      resumo() { const r = gruposDividir(); return r.erro || `${pl(r.grupos.length, "arquivo", "arquivos")}${r.grupos.length > 1 ? " em ZIP" : ""}.`; },
      valido() { return gruposDividir().erro || ""; },
      acao(a, b) {
        if (a === "addfaixa") { const u = S.o.faixas[S.o.faixas.length - 1]; const de = Math.min(total(), (Number(u && u.ate) || 0) + 1); S.o.faixas.push({ de, ate: total() }); renderOpcoes(); atualizarPalco(); }
        if (a === "rmfaixa") { S.o.faixas.splice(Number(b.dataset.i), 1); renderOpcoes(); atualizarPalco(); }
      },
      async executar(c) {
        const r = gruposDividir(); if (r.erro) throw new Error(r.erro);
        const saidas = [];
        for (let i = 0; i < r.grupos.length; i++) {
          c.progresso(`Gerando arquivo ${i + 1} de ${r.grupos.length}…`);
          saidas.push(pdf(r.grupos.length === 1 ? `${base()}-intervalos.pdf` : `${base()}-parte-${String(i + 1).padStart(String(r.grupos.length).length, "0")}.pdf`, await N.extrair(c.L, S.arq[0].buf, r.grupos[i])));
        }
        return saidas;
      },
    },
    remover: {
      aceita: "pdf", estagio: "selecao", rotulo: "Remover páginas",
      padrao: () => ({}),
      opcoes: () => `<p class="est-dica">Clique nas páginas que deseja apagar, ou digite os números.</p>` + campo("Páginas a remover", `<input type="text" data-k="texto" placeholder="2, 5-7" value="${esc(compactar(S.sel))}">`),
      aoMudar: (k) => { if (k === "texto") lerTexto(); return false; },
      resumo: () => (S.sel.size ? `${pl(S.sel.size, "página será removida", "páginas serão removidas")}; ficam ${total() - S.sel.size}.` : "Selecione ao menos uma página."),
      valido: () => (!S.sel.size ? "Selecione ao menos uma página." : S.sel.size >= total() ? "Não é possível remover todas as páginas." : ""),
      async executar(c) { return [pdf(`${base()}-sem-paginas.pdf`, await N.remover(c.L, S.arq[0].buf, [...S.sel]))]; },
    },
    extrair: {
      aceita: "pdf", estagio: "selecao", rotulo: "Extrair páginas",
      padrao: () => ({ separar: false }),
      opcoes: () => `<p class="est-dica">Clique nas páginas que deseja manter, ou digite os números.</p>` + campo("Páginas a extrair", `<input type="text" data-k="texto" placeholder="1-3, 8" value="${esc(compactar(S.sel))}">`) + `<label class="est-check-l"><input type="checkbox" data-k="separar"${S.o.separar ? " checked" : ""}> Salvar cada página em um arquivo separado</label>`,
      aoMudar: (k) => { if (k === "texto") lerTexto(); return false; },
      resumo: () => (S.sel.size ? (S.o.separar ? `${pl(S.sel.size, "arquivo", "arquivos")} em ZIP.` : `1 PDF com ${pl(S.sel.size, "página", "páginas")}.`) : "Selecione ao menos uma página."),
      valido: () => (S.sel.size ? "" : "Selecione ao menos uma página."),
      async executar(c) {
        const ind = [...S.sel].sort((a, b) => a - b);
        if (!S.o.separar) return [pdf(`${base()}-extraido.pdf`, await N.extrair(c.L, S.arq[0].buf, ind))];
        const out = []; for (const i of ind) { c.progresso(`Gerando página ${i + 1}…`); out.push(pdf(`${base()}-pag-${i + 1}.pdf`, await N.extrair(c.L, S.arq[0].buf, [i]))); } return out;
      },
    },
    organizar: {
      aceita: "pdf", estagio: "organizar", rotulo: "Gerar PDF organizado",
      opcoes: () => `<p class="est-dica">Em cada página: ◀ ▶ reordenam, ⟳ gira, ⧉ duplica e ✕ descarta.</p><div class="est-grupo-botoes">${botao("girtodas", "⟳ Girar todas", "est-b-sec")}${botao("inverter", "⇄ Inverter ordem", "est-b-sec")}${botao("restaurar", "↺ Restaurar original", "est-b-sec")}</div>`,
      resumo: () => (S.org ? `${pl(S.org.length, "página", "páginas")} no PDF final.` : ""),
      valido: () => "",
      acao(a) {
        if (a === "girtodas") S.org.forEach((i) => { i.rot = (i.rot + 90) % 360; });
        if (a === "inverter") S.org.reverse();
        if (a === "restaurar") S.org = seq(0, total() - 1).map((i) => ({ origem: i, rot: 0 }));
        palcoOrganizar();
      },
      async executar(c) { return [pdf(`${base()}-organizado.pdf`, await N.organizar(c.L, S.arq[0].buf, S.org.map((i) => ({ origem: i.origem, rot: i.rot }))))]; },
    },
    rodar: {
      aceita: "pdf", estagio: "selecao", girar: true, rotulo: "Salvar PDF girado",
      opcoes: () => `<p class="est-dica">Gire todas as páginas ou, se selecionar algumas, só elas. Também dá para girar uma página pelo botão ⟳.</p><div class="est-grupo-botoes">${botao("g-90", "⟳ 90° direita", "est-b-sec")}${botao("g-270", "⟲ 90° esquerda", "est-b-sec")}${botao("g-180", "↻ 180°", "est-b-sec")}${botao("g-0", "↺ Restaurar", "est-b-sec")}</div>`,
      acao(a) {
        const g = Number(a.slice(2)), alvo = S.sel.size ? [...S.sel] : seq(0, total() - 1);
        alvo.forEach((i) => { S.rot[i] = g === 0 ? 0 : ((S.rot[i] || 0) + g) % 360; });
        palco.querySelectorAll(".est-pg[data-i]").forEach((c) => { c.dataset.rot = S.rot[Number(c.dataset.i)] || 0; aplicarRot(c); }); atualizarResumo();
      },
      resumo() { const n = Object.values(S.rot).filter((v) => v % 360).length; return n ? `${pl(n, "página girada", "páginas giradas")}.` : "Nenhuma página girada ainda."; },
      valido: () => (Object.values(S.rot).some((v) => v % 360) ? "" : "Gire ao menos uma página."),
      async executar(c) { return [pdf(`${base()}-girado.pdf`, await N.organizar(c.L, S.arq[0].buf, seq(0, total() - 1).map((i) => ({ origem: i, rot: S.rot[i] || 0 }))))]; },
    },
    numerar: {
      aceita: "pdf", estagio: "previa", rotulo: "Inserir números",
      padrao: () => ({ pos: "baixo-centro", formato: "numero", primeira: 1, inicio: 1, tam: 11 }),
      opcoes() {
        const p = (v, t) => `<button type="button" data-acao="pos" data-v="${v}" class="${S.o.pos === v ? "on" : ""}" aria-label="${t}" title="${t}"></button>`;
        return campo("Posição", `<div class="est-pos">${p("topo-esquerda", "Topo, esquerda")}${p("topo-centro", "Topo, centro")}${p("topo-direita", "Topo, direita")}${p("baixo-esquerda", "Rodapé, esquerda")}${p("baixo-centro", "Rodapé, centro")}${p("baixo-direita", "Rodapé, direita")}</div>`) +
          campo("Formato", seg("formato", [["numero", "1"], ["pagina", "Página 1"], ["de", "1 de N"], ["pagina-de", "Página 1 de N"]])) +
          campo("Começar a numerar na página", numero("primeira", S.o.primeira, 1, total()), "Use 2 para não numerar a capa.") +
          campo("Primeiro número", numero("inicio", S.o.inicio, 0)) + campo("Tamanho da letra", faixa("tam", S.o.tam, 6, 36, 1, " pt"));
      },
      acao(a, b) { if (a === "pos") { S.o.pos = b.dataset.v; renderOpcoes(); desenharSobre(); } },
      resumo: () => `Numeração a partir da página ${Math.max(1, Math.floor(S.o.primeira) || 1)}.`,
      valido: () => "",
      async executar(c) { return [pdf(`${base()}-numerado.pdf`, await N.numerar(c.L, S.arq[0].buf, { posicao: S.o.pos, formato: S.o.formato, primeira: S.o.primeira, inicio: S.o.inicio, tamanho: S.o.tam }))]; },
    },
    marca: {
      aceita: "pdf", estagio: "previa", rotulo: "Inserir marca d'água",
      padrao: () => ({ texto: "CONFIDENCIAL", tam: 60, ang: 45, opac: 25, cor: "128,128,128" }),
      opcoes: () => campo("Texto", `<input type="text" data-k="texto" value="${esc(S.o.texto)}" maxlength="60">`) + campo("Inclinação", seg("ang", [[45, "Diagonal"], [0, "Horizontal"], [90, "Vertical"]])) +
        campo("Tamanho da letra", faixa("tam", S.o.tam, 12, 160, 2, " pt")) + campo("Opacidade", faixa("opac", S.o.opac, 5, 100, 5, "%")) +
        campo("Cor", `<div class="est-cores">${MARCAS.map(([v, n]) => `<button type="button" data-acao="cor" data-v="${v}" class="${S.o.cor === v ? "on" : ""}" style="background:rgb(${v})" aria-label="${n}" title="${n}"></button>`).join("")}</div>`),
      acao(a, b) { if (a === "cor") { S.o.cor = b.dataset.v; renderOpcoes(); desenharSobre(); } },
      resumo: () => (S.o.texto && S.o.texto.trim() ? "A marca será aplicada em todas as páginas." : "Digite o texto da marca d'água."),
      valido: () => (S.o.texto && S.o.texto.trim() ? "" : "Digite o texto da marca d'água."),
      async executar(c) { return [pdf(`${base()}-marca.pdf`, await N.marcaDagua(c.L, S.arq[0].buf, { texto: S.o.texto, tamanho: S.o.tam, angulo: S.o.ang, opacidade: S.o.opac / 100, cor: S.o.cor }))]; },
    },
    recortar: {
      aceita: "pdf", estagio: "previa", rotulo: "Recortar PDF",
      padrao: () => ({ topo: 0, base: 0, esq: 0, dir: 0 }),
      opcoes: () => `<p class="est-dica">Informe quanto cortar de cada borda, em milímetros. O corte vale para todas as páginas.</p>` +
        campo("Topo", faixa("topo", S.o.topo, 0, 100, 1, " mm")) + campo("Base", faixa("base", S.o.base, 0, 100, 1, " mm")) + campo("Esquerda", faixa("esq", S.o.esq, 0, 100, 1, " mm")) + campo("Direita", faixa("dir", S.o.dir, 0, 100, 1, " mm")) +
        `<div class="est-grupo-botoes">${botao("margem10", "Cortar 10 mm de tudo", "est-b-sec")}${botao("zerar", "Zerar", "est-b-sec")}</div>`,
      acao(a) { const v = a === "margem10" ? 10 : 0; S.o.topo = S.o.base = S.o.esq = S.o.dir = v; renderOpcoes(); desenharSobre(); },
      resumo: () => (S.o.topo || S.o.base || S.o.esq || S.o.dir ? `Corte: topo ${S.o.topo}, base ${S.o.base}, esquerda ${S.o.esq}, direita ${S.o.dir} (mm).` : "Defina o corte de ao menos uma borda."),
      valido: () => (S.o.topo || S.o.base || S.o.esq || S.o.dir ? "" : "Defina o corte de ao menos uma borda."),
      async executar(c) { return [pdf(`${base()}-recortado.pdf`, await N.recortar(c.L, S.arq[0].buf, S.o))]; },
    },
    "jpg-para-pdf": {
      aceita: "img", multi: true, estagio: "arquivos", rotulo: "Criar PDF",
      padrao: () => ({ tamanho: "a4", margem: 10 }),
      opcoes: () => `<p class="est-dica">Use ◀ ▶ para ordenar e ⟳ para girar cada imagem.</p>` + campo("Tamanho da página", seg("tamanho", [["a4", "A4"], ["original", "Tamanho da imagem"]])) + campo("Margem", faixa("margem", S.o.margem, 0, 40, 1, " mm")),
      aoMudar: () => false,
      resumo: () => (S.arq.length ? `${pl(S.arq.length, "página", "páginas")} no PDF.` : "Adicione imagens."),
      valido: () => (S.arq.length ? "" : "Adicione imagens."),
      async executar(c) {
        const imgs = []; for (let i = 0; i < S.arq.length; i++) { c.progresso(`Lendo imagem ${i + 1} de ${S.arq.length}…`); imgs.push(await imagemParaBytes(S.arq[i])); }
        return [pdf("imagens.pdf", await N.imagensParaPdf(c.L, imgs, { tamanho: S.o.tamanho, margem: S.o.margem }))];
      },
    },
    "pdf-para-jpg": {
      aceita: "pdf", estagio: "selecao", rotulo: "Converter em imagens",
      padrao: () => ({ fmt: "jpg", dpi: 150 }),
      opcoes: () => `<p class="est-dica">Sem seleção, todas as páginas são convertidas. Para converter só algumas, clique nelas.</p>` + campo("Formato", seg("fmt", [["jpg", "JPG"], ["png", "PNG"]])) + campo("Resolução", seg("dpi", [[100, "100 dpi"], [150, "150 dpi"], [200, "200 dpi"], [300, "300 dpi"]])),
      aoMudar: () => false,
      resumo: () => `${pl(S.sel.size || total(), "imagem", "imagens")} em ZIP, a ${S.o.dpi} dpi.`,
      valido: () => "",
      async executar(c) {
        const png = S.o.fmt === "png", doc = await docDe(S.arq[0]);
        const idx = S.sel.size ? [...S.sel].sort((a, b) => a - b) : seq(0, total() - 1), saidas = [], nz = String(total()).length;
        for (let k = 0; k < idx.length; k++) {
          c.progresso(`Convertendo página ${idx[k] + 1} (${k + 1} de ${idx.length})…`);
          const pag = await doc.getPage(idx[k] + 1), vp = pag.getViewport({ scale: S.o.dpi / 72 });
          const cv = document.createElement("canvas"); cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height);
          const cx = cv.getContext("2d"); cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
          await pag.render({ canvasContext: cx, viewport: vp, background: "#ffffff" }).promise;
          const blob = await new Promise((r) => cv.toBlob(r, png ? "image/png" : "image/jpeg", 0.92));
          saidas.push({ nome: `${base()}-pag-${String(idx[k] + 1).padStart(nz, "0")}.${png ? "png" : "jpg"}`, dados: new Uint8Array(await blob.arrayBuffer()), mime: png ? "image/png" : "image/jpeg" });
          pag.cleanup();
        }
        return saidas;
      },
    },
  };

  function lerTexto() {
    const t = $("[data-k=texto]", lateral); if (!t) return;
    if (!t.value.trim()) { S.sel = new Set(); t.classList.remove("invalido"); marcarSel(); return; }
    const r = N.intervalos(t.value, total());
    if (r.erro) { t.classList.add("invalido"); t.title = r.erro; return; }
    t.classList.remove("invalido"); t.title = ""; S.sel = new Set(r.paginas); marcarSel();
  }

  // Fotos podem ter orientação gravada (EXIF): passar pelo canvas já a aplica. PNG é mantido sem perdas.
  async function imagemParaBytes(a, filtro) {
    const bmp = await createImageBitmap(a.file, { imageOrientation: "from-image" }), png = a.file.type === "image/png", g = a.rot || 0;
    const cv = document.createElement("canvas"); const troca = g % 180 !== 0;
    cv.width = troca ? bmp.height : bmp.width; cv.height = troca ? bmp.width : bmp.height;
    const cx = cv.getContext("2d");
    if (!png) { cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height); }
    cx.translate(cv.width / 2, cv.height / 2); cx.rotate(g * Math.PI / 180); cx.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
    if (filtro === "cinza" || filtro === "docs") tratar(cx, cv, filtro === "docs");
    const blob = await new Promise((r) => cv.toBlob(r, png && !filtro ? "image/png" : "image/jpeg", 0.95));
    return { dados: new Uint8Array(await blob.arrayBuffer()), tipo: png && !filtro ? "png" : "jpg" };
  }
  // Cinza ou "documento": ajusta níveis para o papel ficar branco e o texto escuro.
  function tratar(cx, cv, docs) {
    const im = cx.getImageData(0, 0, cv.width, cv.height), d = im.data, n = d.length / 4, h = new Uint32Array(256);
    for (let i = 0; i < n; i++) { const g = (d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114) | 0; d[i * 4] = g; h[g]++; }
    let lo = 0, hi = 255;
    if (docs) {
      let ac = 0; for (let v = 0; v < 256; v++) { ac += h[v]; if (ac >= n * 0.01) { lo = v; break; } }
      ac = 0; for (let v = 0; v < 256; v++) { ac += h[v]; if (ac >= n * 0.6) { hi = v; break; } }
      if (hi - lo < 40) { lo = Math.max(0, hi - 120); }
    }
    const k = 255 / Math.max(1, hi - lo);
    for (let i = 0; i < n; i++) { const v = Math.max(0, Math.min(255, ((d[i * 4] - lo) * k) | 0)); d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255; }
    cx.putImageData(im, 0, 0);
  }

  // ---------- Resumo, opções e ação ----------
  function atualizarResumo() {
    if (!S.id) return;
    const f = F(), erro = S.arq.length && f.valido ? f.valido() : "";
    resumoEl.textContent = S.arq.length ? (f.resumo ? f.resumo() : "") : "Adicione um arquivo para começar.";
    acaoBtn.disabled = !S.arq.length || !!erro || S.ocupado || !!S.saidas;
    acaoBtn.title = erro;
  }
  const cardDe = (id) => $(`.pdf-card[data-id="${id}"]`);
  function renderOpcoes() {
    const f = F();
    opcoesEl.innerHTML = S.arq.length && f.opcoes ? f.opcoes() : (S.arq.length ? "" : `<p class="est-dica">${esc(cardDe(S.id).dataset.desc || "")}</p>`);
    atualizarResumo();
    if (S.arq.length && f.aposOpcoes) f.aposOpcoes();
  }
  function mensagem(t, erro) { statusEl.textContent = t || ""; statusEl.className = "est-status" + (erro ? " erro" : ""); }

  async function processar() {
    if (S.ocupado) return;
    const f = F(), erro = f.valido ? f.valido() : "";
    if (erro) { mensagem(erro, true); return; }
    S.ocupado = true; atualizarResumo(); mensagem("Processando…"); acaoBtn.classList.add("ocupado");
    try {
      const L = await lib();
      const out = await f.executar({ L, progresso: (t) => mensagem(t) });
      S.saidas = out.map((s) => ({ ...s, dados: s.dados instanceof Uint8Array ? s.dados : new Uint8Array(s.dados) }));
      mensagem(""); mostrarResultado();
    } catch (e) { mensagem(e && e.message ? e.message : "Não foi possível concluir.", true); }
    S.ocupado = false; acaoBtn.classList.remove("ocupado"); atualizarResumo();
  }

  function baixar(nome, dados, mime) {
    const url = URL.createObjectURL(new Blob([dados], { type: mime }));
    const a = document.createElement("a"); a.href = url; a.download = nome; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  // Troca o nome do arquivo por um campo editável; Enter ou o botão confirmam e baixam, Esc cancela.
  function renomear(li, s, btn) {
    const nomeEl = $(".est-nome", li), ext = (s.nome.match(/\.[^.]+$/) || [""])[0];
    if (btn.dataset.editando) return confirmar();
    btn.dataset.editando = "1"; btn.textContent = "✓ Baixar com este nome";
    const inp = el("input", "est-renomear"); inp.type = "text"; inp.maxLength = 90; inp.value = s.nome.slice(0, s.nome.length - ext.length); inp.setAttribute("aria-label", "Novo nome do arquivo");
    const suf = el("span", "est-ext", ext), caixa = el("span", "est-nome est-nome-edit"); caixa.append(inp, suf); nomeEl.replaceWith(caixa);
    inp.focus(); inp.select();
    function limpo() { return inp.value.replace(/[\\/:*?"<>|\x00-\x1f]/g, "").trim().replace(/\.+$/, "") || s.nome.slice(0, s.nome.length - ext.length); }
    function confirmar() { s.nome = limpo() + ext; baixar(s.nome, s.dados, s.mime); caixa.replaceWith(Object.assign(el("span", "est-nome", s.nome))); delete btn.dataset.editando; btn.textContent = "✎ Renomear e baixar"; }
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); confirmar(); } else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); caixa.replaceWith(el("span", "est-nome", s.nome)); delete btn.dataset.editando; btn.textContent = "✎ Renomear e baixar"; } });
  }
  function visualizar(dados, mime) { const url = URL.createObjectURL(new Blob([dados], { type: mime })); window.open(url, "_blank", "noopener"); setTimeout(() => URL.revokeObjectURL(url), 120000); }

  function mostrarResultado() {
    const w = el("div", "est-pronto"), n = S.saidas.length;
    w.innerHTML = `<div class="est-ok" aria-hidden="true">✓</div><h3>${n > 1 ? `Pronto! ${n} arquivos gerados` : "Pronto! Seu arquivo está pronto"}</h3><p>O processamento foi feito no seu navegador. Nada foi enviado a servidor.</p>`;
    if (n > 1) { const z = el("button", "est-baixar est-baixar-grande", "↓ Baixar tudo (.zip)"); z.type = "button"; z.addEventListener("click", () => baixar(`${base()}-${S.id}.zip`, N.criarZip(S.saidas.map((s) => ({ nome: s.nome, dados: s.dados }))), "application/zip")); w.appendChild(z); }
    const ul = el("ul", "est-saidas");
    S.saidas.forEach((s) => {
      const li = el("li"); li.append(el("span", "est-nome", s.nome), el("span", "est-tam", N.formatarTamanho(s.dados.length)));
      const b = el("button", "est-baixar", "↓ Baixar"); b.type = "button"; b.addEventListener("click", () => baixar(s.nome, s.dados, s.mime));
      li.append(b);
      const rn = el("button", "est-baixar", "✎ Renomear e baixar"); rn.type = "button"; rn.addEventListener("click", () => renomear(li, s, rn)); li.append(rn);
      if (s.mime === "application/pdf" || /^image\//.test(s.mime)) { const v = el("button", "est-b est-b-sec", "Visualizar"); v.type = "button"; v.addEventListener("click", () => visualizar(s.dados, s.mime)); li.append(v); }
      ul.appendChild(li);
    });
    w.appendChild(ul);
    const vol = el("div", "est-pronto-ac");
    vol.append(txtBtn("← Voltar e editar", () => { S.saidas = null; atualizarPalco(); atualizarResumo(); }, "est-b-sec"), txtBtn("Começar de novo", () => abrir(S.id), "est-b-sec"), txtBtn("Outra ferramenta", fechar, "est-b-sec"));
    w.appendChild(vol); palco.replaceChildren(w); atualizarResumo();
  }

  // ---------- Arquivos ----------
  function aoMudarArquivos() {
    S.saidas = null;
    const f = F();
    if (f.estagio !== "arquivos") {
      S.o = f.padrao ? f.padrao() : {}; S.sel = new Set(); S.rot = {}; S.previa = 0; S.sobre = null;
      if (f.estagio === "organizar" && S.arq.length) S.org = seq(0, total() - 1).map((i) => ({ origem: i, rot: 0 }));
    }
    if (f.estagio === "custom" && f.multi && S.arq.length > 2) S.arq = S.arq.slice(-2);
    renderOpcoes(); atualizarPalco();
    if (f.depois) f.depois();
  }
  async function adicionar(lista) {
    const f = F(), arr = [...lista];
    const bons = arr.filter((a) => (f.aceita === "pdf" ? a.type === "application/pdf" || /\.pdf$/i.test(a.name) : /^image\//.test(a.type)));
    if (!bons.length) { mensagem(f.aceita === "pdf" ? "Só arquivos PDF são aceitos aqui." : "Só imagens (JPG, PNG, WebP…) são aceitas aqui.", true); return; }
    mensagem("Lendo arquivo…"); palco.classList.add("carregando");
    let falha = bons.length < arr.length ? (f.aceita === "pdf" ? "Só arquivos PDF são aceitos aqui." : "Só imagens são aceitas aqui.") : "";
    try {
      const L = f.aceita === "pdf" ? await lib() : null;
      const novos = [];
      for (const file of f.multi ? bons : bons.slice(0, 1)) {
        const a = { id: ++S.uid, file, rot: 0 };
        if (L) { try { a.buf = new Uint8Array(await file.arrayBuffer()); a.paginas = await (f.paginasDe ? f.paginasDe(L, a.buf) : N.paginasDe(L, a.buf)); } catch (e) { falha = `${file.name}: ${e.message}`; continue; } }
        else a.url = URL.createObjectURL(file);
        novos.push(a);
      }
      if (novos.length) { S.arq = f.multi ? S.arq.concat(novos) : novos; aoMudarArquivos(); }
    } catch (e) { falha = e.message; }
    palco.classList.remove("carregando"); mensagem(falha, !!falha);
  }

  // ---------- Abrir e fechar ----------
  function construir() {
    raiz = el("div", "est"); raiz.hidden = true; raiz.setAttribute("role", "dialog"); raiz.setAttribute("aria-modal", "true"); raiz.setAttribute("aria-labelledby", "est-titulo");
    raiz.innerHTML = `<header class="est-topo"><button type="button" class="est-voltar" data-acao="fechar">← Studio PDF</button><h2 id="est-titulo"></h2><span class="est-selo">🔒 Processado no seu navegador</span><button type="button" class="est-fechar" data-acao="fechar" aria-label="Fechar">✕</button></header>
<div class="est-corpo"><main class="est-palco" id="est-palco"></main><aside class="est-lateral"><h3 class="est-lat-tit">Opções</h3><div class="est-opcoes" id="est-opcoes"></div><div class="est-rodape"><p id="est-resumo" class="est-resumo"></p><p id="est-status" class="est-status" role="status" aria-live="polite"></p><button type="button" id="est-acao" class="est-acao"></button></div></aside></div>
<input type="file" id="est-entrada" hidden>`;
    document.body.appendChild(raiz);
    palco = $("#est-palco"); lateral = $(".est-lateral", raiz); opcoesEl = $("#est-opcoes"); resumoEl = $("#est-resumo"); statusEl = $("#est-status"); acaoBtn = $("#est-acao"); tituloEl = $("#est-titulo"); entrada = $("#est-entrada");
    entrada.addEventListener("change", () => { adicionar(entrada.files); entrada.value = ""; });
    ["dragenter", "dragover"].forEach((ev) => palco.addEventListener(ev, (e) => { e.preventDefault(); palco.classList.add("arrastando"); }));
    ["dragleave", "drop"].forEach((ev) => palco.addEventListener(ev, (e) => { e.preventDefault(); palco.classList.remove("arrastando"); }));
    palco.addEventListener("drop", (e) => adicionar(e.dataTransfer.files));
    acaoBtn.addEventListener("click", processar);
    raiz.addEventListener("click", (e) => {
      const b = e.target.closest("[data-acao],[data-seg]"); if (!b || !S.id) return;
      if (b.dataset.seg) {
        const k = b.dataset.seg, v = b.dataset.v; S.o[k] = /^-?\d+$/.test(v) ? Number(v) : v;
        const r = F().aoMudar && F().aoMudar(k); renderOpcoes();
        if (r !== false || k === "modo") atualizarPalco();
        if (F().estagio === "previa") desenharSobre();
        return;
      }
      if (b.dataset.acao === "fechar") return fechar();
      if (F().acao) F().acao(b.dataset.acao, b);
    });
    lateral.addEventListener("input", (e) => {
      const t = e.target, k = t.dataset.k;
      if (t.dataset.fx) { const i = Number(t.closest("[data-i]").dataset.i); S.o.faixas[i][t.dataset.fx] = Number(t.value); atualizarPalco(); return; }
      if (!k) return;
      S.o[k] = t.type === "checkbox" ? t.checked : (t.type === "number" || t.type === "range") ? Number(t.value) : t.value;
      const sa = $(`[data-saida="${k}"]`, lateral); if (sa) sa.textContent = t.value + sa.dataset.un;
      const r = F().aoMudar && F().aoMudar(k);
      if (r !== false) atualizarPalco();
      if (F().estagio === "previa") desenharSobre();
      atualizarResumo();
    });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !raiz.hidden) fechar(); });
  }
  let pendente = null; // PDF trazido por ?pdf_url=, entregue à primeira ferramenta de PDF aberta

  async function carregarPdfDaUrl(cards) {
    let bruto; try { bruto = new URLSearchParams(location.search).get("pdf_url"); } catch (e) { return; }
    if (!bruto) return;
    const faixa = document.createElement("div"); faixa.className = "mensagem"; faixa.setAttribute("role", "status");
    const grade = cards[0].parentElement; grade.parentElement.insertBefore(faixa, grade);
    let u; try { u = new URL(bruto); } catch (e) { u = null; }
    if (!u || !/^https?:$/.test(u.protocol)) { faixa.className = "mensagem erro"; faixa.textContent = "O endereço do PDF é inválido. Use um link que comece com http:// ou https://."; return; }
    faixa.textContent = "Baixando o PDF indicado… escolha uma ferramenta quando terminar.";
    const link = (txt) => { const a = document.createElement("a"); a.href = u.href; a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = txt; return a; };
    try {
      const r = await fetch(u.href, { credentials: "omit" });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const b = await r.blob();
      if (b.type && !/pdf|octet-stream/i.test(b.type)) throw new Error("não é PDF");
      const nome = decodeURIComponent((u.pathname.split("/").pop() || "documento")).replace(/\.pdf$/i, "") + ".pdf";
      pendente = new File([b], nome, { type: "application/pdf" });
      faixa.textContent = `PDF "${nome}" carregado. Escolha abaixo a ferramenta que deseja usar nele.`;
    } catch (e) {
      faixa.className = "mensagem alerta";
      faixa.textContent = "O site de origem não permite que o Studio PDF baixe este arquivo diretamente (bloqueio de segurança do navegador, o CORS) ou o link não respondeu. Abra o PDF, salve no seu computador e arraste-o para a ferramenta desejada: ";
      faixa.appendChild(link("abrir o PDF original"));
      faixa.append(".");
    }
  }


  function abrir(id, deHash) {
    const f = FERR[id], card = cardDe(id); if (!f || !card) return;
    if (!raiz) construir();
    S.id = id; S.arq = []; S.sel = new Set(); S.rot = {}; S.org = null; S.saidas = null; S.sobre = null; S.previa = 0; S.o = f.padrao ? f.padrao() : {};
    raiz.className = "est " + ((card.className.match(/g-\w+/) || ["g-org"])[0]);
    tituloEl.textContent = card.dataset.titulo; acaoBtn.textContent = f.rotulo + " →";
    entrada.multiple = !!f.multi; entrada.accept = f.aceita === "pdf" ? "application/pdf,.pdf" : "image/*";
    mensagem(""); renderOpcoes(); atualizarPalco();
    raiz.hidden = false; document.documentElement.classList.add("est-aberto");
    try { history.replaceState(null, "", "#" + id); } catch (e) {}
    if (!deHash) $(".est-fechar", raiz).focus({ preventScroll: true });    if (pendente && f.aceita === "pdf") adicionar([pendente]);

  }
  function fechar() {
    if (!raiz || raiz.hidden) return; raiz.hidden = true; document.documentElement.classList.remove("est-aberto");
    S.id = null; S.arq.forEach((a) => a.url && URL.revokeObjectURL(a.url));
    try { history.replaceState(null, "", location.pathname); } catch (e) {}
    if (cardAntes) cardAntes.focus({ preventScroll: true });
  }

  window.KPEstudio = {
    S, N, FERR, $, el, esc, seq, pl, campo, seg, faixa, botao, mini, txtBtn, pdf, base, total,
    lib, pdfjs, docDe, miniatura, imagemParaBytes, mensagem, atualizarResumo, atualizarPalco, renderOpcoes,
    get palco() { return palco; }, get lateral() { return lateral; }, get entrada() { return entrada; },
  };

  document.addEventListener("DOMContentLoaded", () => {
    const cards = document.querySelectorAll(".pdf-card"); if (!cards.length) return;
    cards.forEach((c) => c.addEventListener("click", () => { cardAntes = c; abrir(c.dataset.id); }));    carregarPdfDaUrl([...cards]).then(() => { const h2 = location.hash.slice(1); if (pendente && !S.id && FERR[h2]) abrir(h2, true); });
    const h = location.hash.slice(1); if (FERR[h] && !new URLSearchParams(location.search).get("pdf_url")) abrir(h, true);

    window.addEventListener("hashchange", () => { const n = location.hash.slice(1); if (FERR[n] && n !== S.id) abrir(n, true); else if (!n && S.id) fechar(); });
  });
})();
