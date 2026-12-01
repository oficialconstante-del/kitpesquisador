/* Studio PDF: ferramentas extras (editar, assinar, formulários, ocultar, comparar, digitalizar, Markdown, OCR,
   comprimir e reparar). Registradas no estúdio criado por pdf-ferramentas.js; tudo roda no navegador. */
(function () {
  const E = window.KPEstudio;
  if (!E) return;
  const { S, N, $, el, esc, seq, pl, campo, seg, faixa, botao, mini, txtBtn, pdf, base, total, FERR } = E;
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const utf8 = (t) => new TextEncoder().encode(t);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const pc = (v) => (v * 100).toFixed(3) + "%";
  const dica = (t) => `<p class="est-dica">${t}</p>`;
  const cor = (k, v) => `<input type="color" data-k="${k}" value="${v}">`;
  const bytesDe = (u) => Uint8Array.from(atob(u.split(",")[1]), (c) => c.charCodeAt(0));
  const doc2 = (L, buf) => L.PDFDocument.load(buf, { ignoreEncryption: true, updateMetadata: false });
  const tamanho = (n) => N.formatarTamanho(n);

  // Lê uma imagem escolhida pelo usuário e a converte em PNG/JPEG (aceita WebP etc.), limitando o tamanho.
  async function carregarImagem(file) {
    const url = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(new Error("Não foi possível ler a imagem.")); r.readAsDataURL(file); });
    const im = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error("Imagem inválida.")); i.src = url; });
    const k = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight)), cv = document.createElement("canvas");
    cv.width = Math.max(1, Math.round(im.naturalWidth * k)); cv.height = Math.max(1, Math.round(im.naturalHeight * k));
    cv.getContext("2d").drawImage(im, 0, 0, cv.width, cv.height);
    const png = file.type !== "image/jpeg", u = cv.toDataURL(png ? "image/png" : "image/jpeg", 0.92);
    return { url: u, bytes: bytesDe(u), ext: png ? "png" : "jpg", ratio: cv.height / cv.width };
  }
  function escolherImagem(ao) {
    const f = document.createElement("input"); f.type = "file"; f.accept = "image/*";
    f.addEventListener("change", async () => { if (!f.files[0]) return; try { ao(await carregarImagem(f.files[0])); } catch (e) { E.mensagem(e.message, true); } });
    f.click();
  }

  // ===================== Colocar itens sobre a página (editar, assinar, ocultar) =====================
  let ctx = null;
  const novoEstado = (extra) => Object.assign({ itens: [], pag: 0, sel: null, uid: 0, modo: "texto", texto: "Texto", tam: 16, cor: "#000000", opac: 100, larg: 25, img: null }, extra);
  const achar = (id) => S.o.itens.find((i) => i.id === Number(id));
  const resumoItens = () => { const n = S.o.itens.length; return n ? `${pl(n, "item inserido", "itens inseridos")}.` : "Nada inserido ainda."; };

  async function palcoColocar() {
    const a = S.arq[0], t = total(), o = S.o; o.pag = clamp(o.pag, 0, t - 1);
    const wrap = el("div", "est-previa"), nav = el("div", "est-previa-nav");
    nav.append(mini("◀", "Página anterior", () => { o.pag--; o.sel = null; palcoColocar(); }, o.pag === 0), el("span", "", `Página ${o.pag + 1} de ${t}`), mini("▶", "Próxima página", () => { o.pag++; o.sel = null; palcoColocar(); }, o.pag === t - 1));
    const folha = el("div", "est-folha"); folha.innerHTML = '<span class="est-carregando">Carregando…</span>';
    wrap.append(nav, folha); E.palco.replaceChildren(wrap); ctx = null;
    const idx = o.pag;
    try {
      const m = await E.miniatura(a, idx, 900);
      if (o.pag !== idx || !folha.isConnected) return;
      folha.style.aspectRatio = `${m.w} / ${m.h}`;
      const im = el("img"); im.src = m.url; im.alt = ""; im.draggable = false;
      const ov = el("div", "est-overlay est-ativo"); folha.replaceChildren(im, ov);
      ctx = { ov, w: m.w, h: m.h }; ligarOverlay(); desenharItens();
    } catch (e) { folha.textContent = "Não foi possível mostrar a página."; }
  }
  function desenharItens() {
    if (!ctx || !ctx.ov.isConnected) return;
    const { ov, w } = ctx, o = S.o; ov.querySelectorAll(".est-it").forEach((n) => n.remove());
    o.itens.filter((i) => i.pag === o.pag).forEach((it) => {
      let n;
      if (it.tipo === "texto") { n = el("span", "est-it est-it-t", it.texto); n.style.fontSize = `${(it.tam / w * 100).toFixed(3)}cqw`; n.style.color = it.cor; }
      else if (it.tipo === "ret") { n = el("div", "est-it est-it-r"); n.style.width = pc(it.w); n.style.height = pc(it.h); n.style.background = it.cor; n.style.opacity = it.opac / 100; }
      else { n = el("img", "est-it est-it-i"); n.src = it.url; n.draggable = false; n.style.width = pc(it.w); }
      n.style.left = pc(it.x); n.style.top = pc(it.y); n.dataset.id = it.id; if (o.sel === it.id) n.classList.add("sel");
      ov.appendChild(n);
    });
  }
  function arrastar(e, it) {
    const r = ctx.ov.getBoundingClientRect(), dx = (e.clientX - r.left) / r.width - it.x, dy = (e.clientY - r.top) / r.height - it.y, n = ctx.ov.querySelector(`[data-id="${it.id}"]`);
    const mv = (ev) => { it.x = clamp((ev.clientX - r.left) / r.width - dx, 0, 1); it.y = clamp((ev.clientY - r.top) / r.height - dy, 0, 1); if (n) { n.style.left = pc(it.x); n.style.top = pc(it.y); } };
    const up = () => { document.removeEventListener("pointermove", mv); document.removeEventListener("pointerup", up); };
    document.addEventListener("pointermove", mv); document.addEventListener("pointerup", up);
  }
  function ligarOverlay() {
    const ov = ctx.ov;
    ov.addEventListener("pointerdown", (e) => {
      const o = S.o, r = ov.getBoundingClientRect(), fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height, alvo = e.target.closest(".est-it");
      e.preventDefault();
      if (alvo) { const it = achar(alvo.dataset.id); o.sel = it.id; desenharItens(); arrastar(e, it); return; }
      o.sel = null;
      const base0 = { id: ++o.uid, pag: o.pag };
      if (o.modo === "ret") {
        const it = Object.assign(base0, { tipo: "ret", x: fx, y: fy, w: 0, h: 0, cor: o.cor, opac: o.opac }); o.itens.push(it);
        const mv = (ev) => { const cx = clamp((ev.clientX - r.left) / r.width, 0, 1), cy = clamp((ev.clientY - r.top) / r.height, 0, 1); it.x = Math.min(fx, cx); it.y = Math.min(fy, cy); it.w = Math.abs(cx - fx); it.h = Math.abs(cy - fy); desenharItens(); };
        const up = () => { document.removeEventListener("pointermove", mv); document.removeEventListener("pointerup", up); if (it.w < 0.004 || it.h < 0.004) o.itens.splice(o.itens.indexOf(it), 1); else o.sel = it.id; desenharItens(); E.atualizarResumo(); };
        document.addEventListener("pointermove", mv); document.addEventListener("pointerup", up); return;
      }
      if (o.modo === "texto") {
        if (!o.texto.trim()) return E.mensagem("Digite o texto ao lado antes de clicar na página.", true);
        const it = Object.assign(base0, { tipo: "texto", x: fx, y: fy, texto: o.texto, tam: o.tam, cor: o.cor }); o.itens.push(it); o.sel = it.id;
      } else {
        const im = S.id === "assinar" ? assinaturaAtual() : o.img;
        if (!im) return E.mensagem(S.id === "assinar" ? "Desenhe sua assinatura (ou escolha uma imagem) antes de clicar na página." : "Escolha uma imagem ao lado antes de clicar na página.", true);
        const w = o.larg / 100, h = w * im.ratio * (ctx.w / ctx.h), it = Object.assign(base0, { tipo: "img", x: clamp(fx - w / 2, 0, 1 - w), y: clamp(fy - h / 2, 0, 1 - h), w, url: im.url, bytes: im.bytes, ext: im.ext, ratio: im.ratio }); o.itens.push(it); o.sel = it.id;
      }
      E.mensagem(""); desenharItens(); E.atualizarResumo();
    });
  }
  document.addEventListener("keydown", (e) => {
    if (!S.id || !S.o || !S.o.itens || !S.o.sel || !["Delete", "Backspace"].includes(e.key)) return;
    if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement && document.activeElement.tagName)) return;
    e.preventDefault(); acaoItens("delsel");
  });
  function acaoItens(a) {
    const o = S.o;
    if (a === "delsel" && o.sel != null) { o.itens = o.itens.filter((i) => i.id !== o.sel); o.sel = null; }
    if (a === "desfazer") { const u = o.itens.pop(); if (u && u.id === o.sel) o.sel = null; }
    desenharItens(); E.atualizarResumo();
  }
  const botoesItens = () => `<div class="est-grupo-botoes">${botao("delsel", "Remover selecionado", "est-b-sec")}${botao("desfazer", "Desfazer último", "est-b-sec")}</div>`;
  function aoMudarItem(k) {
    const o = S.o, it = o.itens.find((i) => i.id === o.sel);
    if (it) {
      if (k === "texto" && it.tipo === "texto") it.texto = o.texto;
      if (k === "tam" && it.tipo === "texto") it.tam = o.tam;
      if (k === "cor" && it.tipo !== "img") it.cor = o.cor;
      if (k === "opac" && it.tipo === "ret") it.opac = o.opac;
      if (k === "larg" && it.tipo === "img") { it.w = o.larg / 100; it.x = clamp(it.x, 0, 1 - it.w); }
      desenharItens();
    }
    E.atualizarResumo(); return false;
  }
  function nomeEmbed(L, font, t) { const cs = font.getCharacterSet(); return [...t].map((c) => (c === "\n" || cs.includes(c.codePointAt(0)) ? c : "?")).join(""); }

  async function exportarItens(L, buf, itens) {
    const doc = await doc2(L, buf), font = await doc.embedFont(L.StandardFonts.Helvetica), pgs = doc.getPages(), cache = new Map();
    for (const it of itens) {
      const pg = pgs[it.pag], { width: W, height: H } = pg.getSize();
      if (pg.getRotation().angle % 360 !== 0) throw new Error(`A página ${it.pag + 1} está girada. Use primeiro a ferramenta Organizar para gravar a rotação ou volte a página à posição original.`);
      if (it.tipo === "texto") pg.drawText(nomeEmbed(L, font, it.texto), { x: it.x * W, y: H - it.y * H - it.tam * 0.8, size: it.tam, font, lineHeight: it.tam * 1.2, color: L.rgb(...rgb(it.cor)) });
      else if (it.tipo === "ret") pg.drawRectangle({ x: it.x * W, y: H - (it.y + it.h) * H, width: it.w * W, height: it.h * H, color: L.rgb(...rgb(it.cor)), opacity: it.opac / 100 });
      else {
        if (!cache.has(it.bytes)) cache.set(it.bytes, it.ext === "png" ? await doc.embedPng(it.bytes) : await doc.embedJpg(it.bytes));
        const w = it.w * W, h = w * it.ratio; pg.drawImage(cache.get(it.bytes), { x: it.x * W, y: H - it.y * H - h, width: w, height: h });
      }
    }
    return doc.save();
  }
  const validoItens = (msg) => () => (S.o.itens.length ? "" : msg);

  FERR.editar = {
    aceita: "pdf", estagio: "custom", palco: palcoColocar, rotulo: "Salvar PDF editado",
    padrao: () => novoEstado({}),
    opcoes() {
      const o = S.o; let h = seg("modo", [["texto", "Texto"], ["ret", "Retângulo"], ["img", "Imagem"]]);
      if (o.modo === "texto") h += campo("Texto", `<textarea data-k="texto" rows="3" maxlength="400">${esc(o.texto)}</textarea>`) + campo("Tamanho", faixa("tam", o.tam, 6, 96, 1, " pt")) + campo("Cor", cor("cor", o.cor)) + dica("Clique na página para inserir o texto e arraste para mover.");
      else if (o.modo === "ret") h += campo("Cor", cor("cor", o.cor)) + campo("Opacidade", faixa("opac", o.opac, 5, 100, 5, "%")) + dica("Arraste sobre a página para desenhar. Com opacidade baixa serve como marca-texto.");
      else h += botao("escolherimg", o.img ? "Trocar imagem" : "Escolher imagem", "est-b-sec est-b-bloco") + (o.img ? `<img class="est-prev-img" src="${o.img.url}" alt="">` : "") + campo("Largura (% da página)", faixa("larg", o.larg, 5, 100, 1, "%")) + dica("Depois de escolher, clique na página para posicionar.");
      return h + botoesItens();
    },
    aoMudar: aoMudarItem, resumo: resumoItens, valido: validoItens("Clique na página para inserir um texto, retângulo ou imagem."),
    acao(a) { if (a === "escolherimg") escolherImagem((im) => { S.o.img = im; E.renderOpcoes(); }); else acaoItens(a); },
    async executar(c) { return [pdf(`${base()}-editado.pdf`, await exportarItens(c.L, S.arq[0].buf, S.o.itens))]; },
  };

  // ---- Assinar ----
  function assinaturaAtual() {
    const o = S.o; if (o.fonte === "img" && o.img) return o.img; if (!o.padSujo) return null;
    const cv = o._pad, d = cv.getContext("2d").getImageData(0, 0, cv.width, cv.height).data; let x0 = cv.width, y0 = cv.height, x1 = 0, y1 = 0;
    for (let y = 0; y < cv.height; y++) for (let x = 0; x < cv.width; x++) if (d[(y * cv.width + x) * 4 + 3] > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 <= x0) return null;
    const m = 6; x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(cv.width, x1 + m); y1 = Math.min(cv.height, y1 + m);
    const rc = document.createElement("canvas"); rc.width = x1 - x0; rc.height = y1 - y0; rc.getContext("2d").drawImage(cv, x0, y0, rc.width, rc.height, 0, 0, rc.width, rc.height);
    const u = rc.toDataURL("image/png"); return { url: u, bytes: bytesDe(u), ext: "png", ratio: rc.height / rc.width };
  }
  function ligarPad() {
    const cv = $(".est-pad", E.lateral); if (!cv) return;
    const c = cv.getContext("2d"), o = S.o; c.drawImage(o._pad, 0, 0);
    let ativo = false, ux = 0, uy = 0;
    const pos = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; };
    const traco = (x1, y1, x2, y2) => { for (const g of [c, o._pad.getContext("2d")]) { g.strokeStyle = o.tinta; g.lineWidth = 3.2; g.lineCap = "round"; g.lineJoin = "round"; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); } o.padSujo = true; o.fonte = "pad"; };
    cv.addEventListener("pointerdown", (e) => { ativo = true; [ux, uy] = pos(e); cv.setPointerCapture(e.pointerId); traco(ux, uy, ux + 0.1, uy + 0.1); e.preventDefault(); });
    cv.addEventListener("pointermove", (e) => { if (!ativo) return; const [x, y] = pos(e); traco(ux, uy, x, y); ux = x; uy = y; });
    ["pointerup", "pointercancel"].forEach((ev) => cv.addEventListener(ev, () => { ativo = false; }));
  }
  FERR.assinar = {
    aceita: "pdf", estagio: "custom", palco: palcoColocar, rotulo: "Salvar PDF assinado",
    padrao: () => { const p = document.createElement("canvas"); p.width = 560; p.height = 200; return novoEstado({ modo: "img", larg: 25, _pad: p, padSujo: false, tinta: "#111111", fonte: "pad" }); },
    opcoes: () => dica("Desenhe sua assinatura abaixo, clique na página para posicioná-la e arraste para ajustar.") + `<canvas class="est-pad" width="560" height="200" aria-label="Área para desenhar a assinatura"></canvas><div class="est-grupo-botoes">${botao("limpar", "Limpar", "est-b-sec")}${botao("escolherimg", "Usar uma imagem…", "est-b-sec")}</div>` + campo("Tinta", seg("tinta", [["#111111", "Preto"], ["#1b3a6b", "Azul"]])) + campo("Largura (% da página)", faixa("larg", S.o.larg, 5, 80, 1, "%")) + botoesItens(),
    aposOpcoes: ligarPad, aoMudar: aoMudarItem, resumo: resumoItens, valido: validoItens("Desenhe a assinatura e clique na página para colocá-la."),
    acao(a) {
      const o = S.o;
      if (a === "limpar") { o._pad.getContext("2d").clearRect(0, 0, 560, 200); o.padSujo = false; o.fonte = o.img ? "img" : "pad"; E.renderOpcoes(); }
      else if (a === "escolherimg") escolherImagem((im) => { o.img = im; o.fonte = "img"; E.mensagem("Imagem da assinatura pronta. Clique na página para posicioná-la."); });
      else acaoItens(a);
    },
    async executar(c) { return [pdf(`${base()}-assinado.pdf`, await exportarItens(c.L, S.arq[0].buf, S.o.itens))]; },
  };

  // ---- Ocultar (tarja de verdade: a página vira imagem) ----
  FERR.ocultar = {
    aceita: "pdf", estagio: "custom", palco: palcoColocar, rotulo: "Aplicar tarjas",
    padrao: () => novoEstado({ modo: "ret", cor: "#000000", opac: 100, dpi: 150 }),
    opcoes: () => dica("Arraste sobre a página para cobrir os trechos que quer ocultar.") + campo("Cor da tarja", seg("cor", [["#000000", "Preto"], ["#ffffff", "Branco"]])) + campo("Qualidade das páginas tarjadas", seg("dpi", [[100, "100 dpi"], [150, "150 dpi"], [200, "200 dpi"]])) + dica("Nas páginas com tarja, o conteúdo coberto é removido de verdade: a página vira imagem e o texto dela deixa de ser selecionável. As demais ficam intactas.") + botoesItens(),
    aoMudar: aoMudarItem, resumo: () => (S.o.itens.length ? `${pl(S.o.itens.length, "tarja", "tarjas")} em ${new Set(S.o.itens.map((i) => i.pag)).size} página(s).` : "Nenhuma tarja ainda."), valido: validoItens("Desenhe ao menos uma tarja."),
    acao: acaoItens,
    async executar(c) {
      const L = c.L, src = await doc2(L, S.arq[0].buf), out = await L.PDFDocument.create(), docjs = await E.docDe(S.arq[0]), cores = {};
      for (let i = 0; i < src.getPageCount(); i++) {
        const its = S.o.itens.filter((x) => x.pag === i);
        if (!its.length) { const [p] = await out.copyPages(src, [i]); out.addPage(p); continue; }
        c.progresso(`Tarjando a página ${i + 1}…`);
        const pag = await docjs.getPage(i + 1), vp = pag.getViewport({ scale: S.o.dpi / 72 }), cv = document.createElement("canvas"); cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height);
        const g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height);
        await pag.render({ canvasContext: g, viewport: vp, background: "#ffffff" }).promise;
        for (const it of its) { g.fillStyle = S.o.cor; g.fillRect(it.x * cv.width - 1, it.y * cv.height - 1, it.w * cv.width + 2, it.h * cv.height + 2); }
        const blob = await new Promise((r) => cv.toBlob(r, "image/jpeg", 0.9)), img = await out.embedJpg(new Uint8Array(await blob.arrayBuffer()));
        const sz = src.getPage(i).getSize(), giro = src.getPage(i).getRotation().angle % 180 !== 0, W = giro ? sz.height : sz.width, H = giro ? sz.width : sz.height;
        out.addPage([W, H]).drawImage(img, { x: 0, y: 0, width: W, height: H }); pag.cleanup(); void cores;
      }
      return [pdf(`${base()}-tarjado.pdf`, await out.save())];
    },
  };

  // ===================== Formulários =====================
  const tipoCampo = (L, f) => (f instanceof L.PDFTextField ? "t" : f instanceof L.PDFCheckBox ? "c" : f instanceof L.PDFDropdown || f instanceof L.PDFOptionList ? "l" : f instanceof L.PDFRadioGroup ? "r" : null);
  FERR.formularios = {
    aceita: "pdf", estagio: "previa", rotulo: "Salvar formulário preenchido",
    padrao: () => ({ campos: null, achatar: false }),
    async depois() {
      const o = S.o, a = S.arq[0];
      try {
        const L = await E.lib(), form = (await doc2(L, a.buf)).getForm(); o.campos = [];
        form.getFields().forEach((f) => {
          const t = tipoCampo(L, f); if (!t) return; const i = o.campos.length, c = { nome: f.getName(), t };
          if (t === "t") o["v" + i] = f.getText() || ""; else if (t === "c") o["v" + i] = f.isChecked();
          else { c.opcoes = f.getOptions(); const s = f.getSelected ? f.getSelected() : ""; o["v" + i] = Array.isArray(s) ? s[0] || "" : s || ""; }
          o.campos.push(c);
        });
      } catch (e) { o.campos = []; }
      if (S.id === "formularios" && S.arq[0] === a) { E.renderOpcoes(); }
    },
    opcoes() {
      const o = S.o; if (!o.campos) return dica("Procurando campos de formulário…");
      if (!o.campos.length) return dica("Este PDF não tem campos de formulário preenchíveis. Para escrever sobre um PDF comum, use a ferramenta Editar PDF.");
      const h = o.campos.map((c, i) => {
        const v = o["v" + i];
        if (c.t === "c") return `<label class="est-check-l"><input type="checkbox" data-k="v${i}"${v ? " checked" : ""}> ${esc(c.nome)}</label>`;
        if (c.t === "t") return campo(esc(c.nome), `<input type="text" data-k="v${i}" value="${esc(v)}">`);
        return campo(esc(c.nome), `<select data-k="v${i}"><option value=""></option>${c.opcoes.map((x) => `<option value="${esc(x)}"${x === v ? " selected" : ""}>${esc(x)}</option>`).join("")}</select>`);
      }).join("");
      return dica(`${pl(o.campos.length, "campo encontrado", "campos encontrados")}. Preencha abaixo.`) + h + `<label class="est-check-l"><input type="checkbox" data-k="achatar"${o.achatar ? " checked" : ""}> Travar o resultado (o formulário deixa de ser editável)</label>`;
    },
    aoMudar: () => false,
    resumo: () => (S.o.campos ? (S.o.campos.length ? `${pl(S.o.campos.length, "campo", "campos")} no formulário.` : "Nenhum campo encontrado.") : "Lendo o formulário…"),
    valido: () => (S.o.campos && S.o.campos.length ? "" : "Este PDF não tem campos preenchíveis."),
    async executar(c) {
      const L = c.L, doc = await doc2(L, S.arq[0].buf), form = doc.getForm(), o = S.o, mapa = new Map(form.getFields().map((f) => [f.getName(), f]));
      o.campos.forEach((cp, i) => {
        const f = mapa.get(cp.nome), v = o["v" + i]; if (!f) return;
        if (cp.t === "t") f.setText(v); else if (cp.t === "c") { if (v) f.check(); else f.uncheck(); } else if (v) f.select(v);
      });
      if (o.achatar) form.flatten();
      return [pdf(`${base()}-preenchido.pdf`, await doc.save())];
    },
  };

  // ===================== Comparar =====================
  async function linhasDe(a) {
    if (a.linhas) return a.linhas;
    const d = await E.docDe(a), out = [];
    for (let p = 1; p <= a.paginas; p++) {
      const tc = await (await d.getPage(p)).getTextContent(); let cur = "", y = null;
      const push = () => { const t = cur.replace(/\s+/g, " ").trim(); if (t) out.push({ p, t }); cur = ""; };
      for (const it of tc.items) { if (typeof it.str !== "string") continue; const yy = it.transform[5]; if (y !== null && Math.abs(yy - y) > 3) push(); cur += it.str; y = yy; if (it.hasEOL) { push(); y = null; } }
      push();
    }
    return (a.linhas = out);
  }
  function diffLinhas(A, B, norm) {
    const ka = A.map((x) => norm(x.t)), kb = B.map((x) => norm(x.t)); let i0 = 0;
    while (i0 < ka.length && i0 < kb.length && ka[i0] === kb[i0]) i0++;
    let ea = ka.length, eb = kb.length; while (ea > i0 && eb > i0 && ka[ea - 1] === kb[eb - 1]) { ea--; eb--; }
    const n = ea - i0, m = eb - i0, dif = [];
    if (Math.min(n, m) >= 65535 || n * m > 3e7) return null;
    const w = m + 1, L = new Uint16Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i * w + j] = ka[i0 + i] === kb[i0 + j] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1]);
    let i = 0, j = 0;
    while (i < n && j < m) { if (ka[i0 + i] === kb[i0 + j]) { i++; j++; } else if (L[(i + 1) * w + j] >= L[i * w + j + 1]) dif.push({ t: "rem", x: A[i0 + i++] }); else dif.push({ t: "add", x: B[i0 + j++] }); }
    while (i < n) dif.push({ t: "rem", x: A[i0 + i++] }); while (j < m) dif.push({ t: "add", x: B[i0 + j++] });
    return dif;
  }
  const normaliza = (ign) => (t) => (ign ? t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim() : t);
  async function compararAgora() {
    const o = S.o, [a, b] = S.arq; if (!b) return; o.res = null; E.atualizarPalco();
    try {
      const [A, B] = [await linhasDe(a), await linhasDe(b)], norm = normaliza(o.ign), dif = diffLinhas(A, B, norm);
      if (S.arq[0] !== a || S.arq[1] !== b || S.id !== "comparar") return;
      if (dif) o.res = { dif, linhasA: A.length, linhasB: B.length };
      else { const pg = (L) => { const m = new Map(); L.forEach((x) => m.set(x.p, (m.get(x.p) || "") + " " + norm(x.t))); return m; }, pa = pg(A), pb = pg(B), difs = []; for (let p = 1; p <= Math.max(a.paginas, b.paginas); p++) if ((pa.get(p) || "") !== (pb.get(p) || "")) difs.push(p); o.res = { paginas: difs, linhasA: A.length, linhasB: B.length }; }
    } catch (e) { o.res = { erro: e.message }; }
    E.atualizarPalco(); E.atualizarResumo();
  }
  function listaDif(res, limite) {
    const ul = el("div", "est-dif");
    res.dif.slice(0, limite).forEach((d) => { const r = el("div", "est-dif-l " + d.t); r.append(el("span", "est-dif-m", d.t === "rem" ? "−" : "+"), el("span", "est-dif-t", d.x.t), el("span", "est-dif-p", `pág. ${d.x.p}`)); ul.appendChild(r); });
    return ul;
  }
  function palcoComparar() {
    const o = S.o, p = E.palco, w = el("div", "est-comp");
    const cab = el("div", "est-barra"), esq = el("div", "est-barra-esq"), dir = el("div", "est-barra-dir");
    S.arq.forEach((a, i) => esq.append(el("span", "est-comp-arq", `${i === 0 ? "Original" : "Revisado"}: ${a.file.name} (${pl(a.paginas, "pág.", "págs.")})`)));
    if (S.arq.length < 2) dir.append(txtBtn("+ Adicionar o segundo PDF", () => E.entrada.click(), "est-b-sec"));
    else dir.append(txtBtn("⇄ Trocar ordem", () => { S.arq.reverse(); compararAgora(); }, "est-b-sec"));
    cab.append(esq, dir); w.appendChild(cab);
    if (S.arq.length < 2) { w.appendChild(el("p", "est-aviso est-neutro", "Adicione o PDF revisado para comparar com o original.")); p.replaceChildren(w); return; }
    const r = o.res;
    if (!r) w.appendChild(el("p", "est-aviso est-neutro", "Lendo e comparando os textos…"));
    else if (r.erro) w.appendChild(el("p", "est-aviso", r.erro));
    else if (r.paginas) { w.appendChild(el("p", "est-aviso est-neutro", r.paginas.length ? `Os arquivos são grandes demais para comparar linha a linha. Páginas com diferença: ${r.paginas.join(", ")}.` : "Os textos são iguais.")); }
    else {
      const rem = r.dif.filter((d) => d.t === "rem").length, add = r.dif.length - rem;
      w.appendChild(el("p", "est-comp-res", r.dif.length ? `${pl(rem, "linha removida", "linhas removidas")} e ${pl(add, "linha adicionada", "linhas adicionadas")}.` : "Nenhuma diferença de texto encontrada."));
      w.appendChild(listaDif(r, 600));
      if (r.dif.length > 600) w.appendChild(el("p", "est-aviso est-neutro", "Mostrando as 600 primeiras diferenças. O relatório baixado traz todas."));
    }
    p.replaceChildren(w);
  }
  FERR.comparar = {
    aceita: "pdf", multi: true, estagio: "custom", palco: palcoComparar, rotulo: "Baixar relatório",
    padrao: () => ({ res: null, ign: true }),
    depois() { if (S.arq.length > 2) S.arq = S.arq.slice(-2); compararAgora(); },
    opcoes: () => dica("Compara o texto do original com o do revisado e lista o que foi removido e o que foi acrescentado. A comparação é feita por linha.") + `<label class="est-check-l"><input type="checkbox" data-k="ign"${S.o.ign ? " checked" : ""}> Ignorar maiúsculas, acentuação de pontuação e espaços</label>`,
    aoMudar(k) { if (k === "ign") compararAgora(); return false; },
    resumo: () => (S.arq.length < 2 ? "Adicione os dois PDFs." : S.o.res ? (S.o.res.dif ? `${pl(S.o.res.dif.length, "diferença", "diferenças")} encontradas.` : "Comparação concluída.") : "Comparando…"),
    valido: () => (S.arq.length < 2 ? "Adicione os dois PDFs." : !S.o.res ? "Aguarde a comparação terminar." : S.o.res.erro || ""),
    async executar() {
      const r = S.o.res, cabeca = `<meta charset="utf-8"><title>Comparação de PDFs</title><style>body{font:15px/1.5 system-ui,sans-serif;max-width:60rem;margin:2rem auto;padding:0 1rem}h1{font-size:1.4rem}.l{display:flex;gap:.6rem;padding:.25rem .5rem;border-radius:4px}.rem{background:#fde7e7}.add{background:#e4f6e8}.m{font-weight:700;width:1rem}.p{margin-left:auto;color:#666;font-size:.8rem;white-space:nowrap}</style>`;
      let corpo = `<h1>Comparação de PDFs</h1><p><b>Original:</b> ${esc(S.arq[0].file.name)}<br><b>Revisado:</b> ${esc(S.arq[1].file.name)}</p>`;
      if (r.dif) corpo += `<p>${r.dif.length} diferença(s).</p>` + r.dif.map((d) => `<div class="l ${d.t}"><span class="m">${d.t === "rem" ? "−" : "+"}</span><span>${esc(d.x.t)}</span><span class="p">pág. ${d.x.p}</span></div>`).join("");
      else corpo += `<p>Páginas com diferença: ${r.paginas.join(", ") || "nenhuma"}.</p>`;
      return [{ nome: `comparacao-${N.nomeBase(S.arq[0].file.name)}-x-${N.nomeBase(S.arq[1].file.name)}.html`, dados: utf8(`<!doctype html><html lang="pt-BR"><head>${cabeca}</head><body>${corpo}</body></html>`), mime: "text/html" }];
    },
  };

  // ===================== Digitalizar (fotos ou imagens em PDF) =====================
  const filtros = [["cor", "Colorido"], ["cinza", "Cinza"], ["docs", "Documento"]];
  FERR.digitalizar = Object.assign({}, FERR["jpg-para-pdf"], {
    rotulo: "Criar PDF digitalizado",
    padrao: () => ({ tamanho: "a4", margem: 5, filtro: "docs" }),
    opcoes: () => botao("foto", "📷 Tirar foto", "est-b-sec est-b-bloco") + dica("No celular, abre a câmera. No computador, escolha as imagens ou fotos das páginas. Use ◀ ▶ para ordenar e ⟳ para girar.") + campo("Aparência", seg("filtro", filtros)) + dica("Documento: fundo mais branco e texto mais escuro, como um scanner.") + campo("Tamanho da página", seg("tamanho", [["a4", "A4"], ["original", "Tamanho da imagem"]])) + campo("Margem", faixa("margem", S.o.margem, 0, 40, 1, " mm")),
    acao(a) { if (a !== "foto") return; const rm = () => { E.entrada.removeAttribute("capture"); E.entrada.removeEventListener("change", rm); }; E.entrada.setAttribute("capture", "environment"); E.entrada.addEventListener("change", rm); E.entrada.click(); },
    async executar(c) {
      const imgs = []; for (let i = 0; i < S.arq.length; i++) { c.progresso(`Tratando imagem ${i + 1} de ${S.arq.length}…`); imgs.push(await E.imagemParaBytes(S.arq[i], S.o.filtro)); }
      return [pdf("digitalizado.pdf", await N.imagensParaPdf(c.L, imgs, { tamanho: S.o.tamanho, margem: S.o.margem }))];
    },
  });

  // ===================== PDF para Markdown =====================
  async function paraMarkdown(a, indices, opc, prog) {
    const d = await E.docDe(a), paginas = [];
    for (let k = 0; k < indices.length; k++) {
      prog(`Lendo a página ${indices[k] + 1}…`);
      const tc = await (await d.getPage(indices[k] + 1)).getTextContent(), linhas = []; let cur = null;
      for (const it of tc.items) {
        if (typeof it.str !== "string") continue;
        const y = it.transform[5], h = Math.abs(it.height) || Math.abs(it.transform[3]) || 10;
        if (cur && Math.abs(y - cur.y) > h * 0.5) { linhas.push(cur); cur = null; }
        if (!cur) cur = { y, h: 0, t: "", fim: null };
        if (cur.fim !== null && it.transform[4] - cur.fim > h * 0.25 && !/^\s/.test(it.str) && !/\s$/.test(cur.t)) cur.t += " ";
        cur.t += it.str; cur.h = Math.max(cur.h, h); cur.fim = it.transform[4] + (it.width || 0);
        if (it.hasEOL) { linhas.push(cur); cur = null; }
      }
      if (cur) linhas.push(cur);
      paginas.push(linhas.map((l) => ({ y: l.y, h: l.h, t: l.t.replace(/\s+/g, " ").trim() })).filter((l) => l.t));
    }
    const peso = new Map(); paginas.flat().forEach((l) => { const k = Math.round(l.h); peso.set(k, (peso.get(k) || 0) + l.t.length); });
    const corpo = [...peso.entries()].sort((a, b) => b[1] - a[1])[0] ? [...peso.entries()].sort((a, b) => b[1] - a[1])[0][0] : 10;
    return paginas.map((ls) => {
      const par = []; let aberto = null, ant = null;
      const fecha = () => { if (aberto) par.push(aberto); aberto = null; };
      for (const l of ls) {
        const nivel = opc.titulos && l.t.length < 140 && !/[.;,]$/.test(l.t) ? (l.h >= corpo * 1.6 ? 1 : l.h >= corpo * 1.35 ? 2 : l.h >= corpo * 1.15 ? 3 : 0) : 0;
        const item = /^[•◦▪●■\-–—]\s+/.test(l.t) ? "- " + l.t.replace(/^[•◦▪●■\-–—]\s+/, "") : /^\d+[.)]\s/.test(l.t) ? l.t : null;
        if (nivel) { fecha(); par.push("#".repeat(nivel) + " " + l.t); ant = null; continue; }
        if (item) { fecha(); par.push(item); ant = null; continue; }
        const perto = ant && Math.abs(ant.y - l.y) <= Math.max(ant.h, l.h) * 1.8;
        if (aberto && perto) aberto = /\p{L}-$/u.test(aberto) && /^\p{Ll}/u.test(l.t) ? aberto.slice(0, -1) + l.t : aberto + " " + l.t;
        else { fecha(); aberto = l.t; }
        ant = l;
      }
      fecha(); return par.join("\n\n");
    }).filter(Boolean).join(opc.separar ? "\n\n---\n\n" : "\n\n");
  }
  FERR["pdf-para-md"] = {
    aceita: "pdf", estagio: "selecao", rotulo: "Converter em Markdown",
    padrao: () => ({ titulos: true, separar: false }),
    opcoes: () => dica("Sem seleção, todas as páginas são convertidas. Para converter só algumas, clique nelas.") + `<label class="est-check-l"><input type="checkbox" data-k="titulos"${S.o.titulos ? " checked" : ""}> Marcar títulos pelo tamanho da letra</label><label class="est-check-l"><input type="checkbox" data-k="separar"${S.o.separar ? " checked" : ""}> Separar páginas com uma linha (---)</label>` + dica("Extrai o texto e a estrutura básica (títulos, listas e parágrafos). Tabelas e colunas múltiplas não são preservadas. PDFs escaneados precisam passar antes pelo OCR."),
    aoMudar: () => false, resumo: () => `${pl(S.sel.size || total(), "página", "páginas")} para converter.`, valido: () => "",
    async executar(c) {
      const idx = S.sel.size ? [...S.sel].sort((a, b) => a - b) : seq(0, total() - 1), md = await paraMarkdown(S.arq[0], idx, S.o, c.progresso);
      if (!md.trim()) throw new Error("Não foi encontrado texto neste PDF. Se ele for escaneado, use primeiro a ferramenta OCR.");
      return [{ nome: `${base()}.md`, dados: utf8(md + "\n"), mime: "text/markdown" }];
    },
  };

  // ===================== OCR =====================
  let pTess = null;
  const tess = () => pTess || (pTess = new Promise((ok, no) => {
    if (window.Tesseract) return ok(window.Tesseract);
    const s = document.createElement("script"); s.src = "/vendor/tesseract/tesseract.min.js"; s.onload = () => ok(window.Tesseract);
    s.onerror = () => { pTess = null; no(new Error("Não foi possível carregar o reconhecedor de texto. Verifique a conexão.")); }; document.head.appendChild(s);
  }));
  const palavrasDe = (data) => { if (data.words && data.words.length) return data.words; const o = []; (data.blocks || []).forEach((b) => b.paragraphs.forEach((p) => p.lines.forEach((l) => l.words.forEach((w) => o.push(w))))); return o; };
  FERR.ocr = {
    aceita: "pdf", estagio: "selecao", rotulo: "Reconhecer texto (OCR)",
    padrao: () => ({ idioma: "por", dpi: 200 }),
    opcoes: () => dica("Torna pesquisável e selecionável o texto de PDFs escaneados. Sem seleção, todas as páginas passam pelo OCR; para fazer só algumas, clique nelas.") + campo("Idioma do documento", seg("idioma", [["por", "Português"], ["eng", "Inglês"], ["por+eng", "Português + Inglês"]])) + campo("Resolução da leitura", seg("dpi", [[150, "150 dpi"], [200, "200 dpi"], [300, "300 dpi"]])) + dica("Na primeira vez, o navegador baixa o modelo de idioma (de 2 a 4 MB). A leitura leva alguns segundos por página, e o visual do PDF não muda: o texto é adicionado de forma invisível."),
    aoMudar: () => false, resumo: () => `${pl(S.sel.size || total(), "página", "páginas")} para reconhecer.`, valido: () => "",
    async executar(c) {
      const T = await tess(), L = c.L; c.progresso("Carregando o reconhecedor de texto…");
      const worker = await T.createWorker(S.o.idioma.split("+"), 1, { workerPath: "/vendor/tesseract/worker.min.js", corePath: "/vendor/tesseract/core", langPath: "/vendor/tesseract/lang", workerBlobURL: false, gzip: true });
      try {
        const doc = await doc2(L, S.arq[0].buf), font = await doc.embedFont(L.StandardFonts.Helvetica), cs = font.getCharacterSet(), d = await E.docDe(S.arq[0]);
        const idx = S.sel.size ? [...S.sel].sort((a, b) => a - b) : seq(0, total() - 1); let achadas = 0;
        for (let k = 0; k < idx.length; k++) {
          c.progresso(`Reconhecendo a página ${idx[k] + 1} (${k + 1} de ${idx.length})…`);
          const pag = await d.getPage(idx[k] + 1), vp = pag.getViewport({ scale: S.o.dpi / 72 }), cv = document.createElement("canvas"); cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height);
          const g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height);
          await pag.render({ canvasContext: g, viewport: vp, background: "#ffffff" }).promise; pag.cleanup();
          const { data } = await worker.recognize(cv, {}, { blocks: true }), page = doc.getPage(idx[k]), { width: W, height: H } = page.getSize();
          if (page.getRotation().angle % 360 !== 0) throw new Error(`A página ${idx[k] + 1} está girada; volte-a à posição original antes do OCR.`);
          const s = W / cv.width;
          for (const w of palavrasDe(data)) {
            const t = [...(w.text || "")].filter((ch) => cs.includes(ch.codePointAt(0))).join(""); if (!t.trim()) continue;
            const b = w.bbox, alvo = (b.x1 - b.x0) * s, base1 = font.widthOfTextAtSize(t, 10); if (!(alvo > 0) || !(base1 > 0)) continue;
            page.drawText(t, { x: b.x0 * s, y: H - b.y1 * s + (b.y1 - b.y0) * s * 0.2, size: clamp(10 * alvo / base1, 2, 90), font, opacity: 0 }); achadas++;
          }
        }
        if (!achadas) throw new Error("Nenhum texto foi reconhecido. Confira o idioma escolhido e a resolução.");
        const dados = await doc.save(), o = pdf(`${base()}-ocr.pdf`, dados); o.nota = `${achadas} palavras reconhecidas.`; return [o];
      } finally { try { await worker.terminate(); } catch (e) { /* ignora */ } }
    },
  };

  // ===================== Comprimir =====================
  const NIVEIS = { leve: [2200, 0.82], medio: [1500, 0.66], forte: [1000, 0.5] };
  async function recomprimirImagens(L, buf, nivel, prog) {
    const [maxLado, q] = NIVEIS[nivel], doc = await doc2(L, buf), ctxd = doc.context, N_ = L.PDFName.of, str = (x) => (x ? String(x) : "");
    let trocadas = 0, ganho = 0; const lista = ctxd.enumerateIndirectObjects().filter(([, ob]) => ob instanceof L.PDFRawStream && str(ob.dict.get(N_("Subtype"))) === "/Image");
    for (let n = 0; n < lista.length; n++) {
      const [ref, obj] = lista[n], d = obj.dict; prog(`Otimizando imagem ${n + 1} de ${lista.length}…`);
      try {
        const w = d.get(N_("Width")).asNumber(), h = d.get(N_("Height")).asNumber(), bpc = d.get(N_("BitsPerComponent")), cs = str(d.get(N_("ColorSpace"))), f = d.get(N_("Filter"));
        if (d.has(N_("ImageMask")) || d.has(N_("Mask")) || (bpc && bpc.asNumber() !== 8) || obj.contents.length < 30000 || cs === "/DeviceCMYK") continue;
        const fn = f instanceof L.PDFArray ? (f.size() === 1 ? str(f.get(0)) : "") : str(f); let bmp;
        if (fn === "/DCTDecode") bmp = await createImageBitmap(new Blob([obj.contents], { type: "image/jpeg" }));
        else if (fn === "/FlateDecode" && !d.has(N_("DecodeParms")) && (cs === "/DeviceRGB" || cs === "/DeviceGray") && typeof DecompressionStream !== "undefined") {
          const raw = new Uint8Array(await new Response(new Blob([obj.contents]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer()), nc = cs === "/DeviceRGB" ? 3 : 1;
          if (raw.length !== w * h * nc) continue;
          const px = new Uint8ClampedArray(w * h * 4); for (let i = 0, p = 0; i < w * h; i++, p += nc) { px[i * 4] = raw[p]; px[i * 4 + 1] = raw[p + (nc === 3 ? 1 : 0)]; px[i * 4 + 2] = raw[p + (nc === 3 ? 2 : 0)]; px[i * 4 + 3] = 255; }
          bmp = await createImageBitmap(new ImageData(px, w, h));
        } else continue;
        const k = Math.min(1, maxLado / Math.max(w, h)), nw = Math.max(1, Math.round(w * k)), nh = Math.max(1, Math.round(h * k)), cv = document.createElement("canvas"); cv.width = nw; cv.height = nh;
        const g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, nw, nh); g.drawImage(bmp, 0, 0, nw, nh); bmp.close && bmp.close();
        const blob = await new Promise((r) => cv.toBlob(r, "image/jpeg", q)), bytes = new Uint8Array(await blob.arrayBuffer());
        if (bytes.length >= obj.contents.length * 0.9) continue;
        const nd = ctxd.obj({ Type: "XObject", Subtype: "Image", Width: nw, Height: nh, ColorSpace: "DeviceRGB", BitsPerComponent: 8, Filter: "DCTDecode", Length: bytes.length });
        if (d.has(N_("SMask"))) nd.set(N_("SMask"), d.get(N_("SMask")));
        ctxd.assign(ref, L.PDFRawStream.of(nd, bytes)); trocadas++; ganho += obj.contents.length - bytes.length;
      } catch (e) { /* imagem que não pôde ser lida: mantém a original */ }
    }
    return { bytes: await doc.save({ useObjectStreams: true }), trocadas, total: lista.length, ganho };
  }
  // ===================== Buscar no PDF por significado (IA local) =====================
  // O texto do PDF é lido com o PDF.js, dividido em trechos (~150 palavras), e cada trecho vira um vetor de significado
  // calculado no navegador pelo modelo multilíngue E5 (/js/ia-worker.js). A pergunta do usuário vira outro vetor, e os
  // trechos mais próximos aparecem com a página. Nada do PDF sai do computador; só o modelo é baixado, uma vez.
  const LIMITE_TRECHOS = 2500;
  let iaTrab = null, iaSeq = 0;
  const iaPend = new Map();
  function iaEnviar(textos, aoMsg) {
    if (!iaTrab) {
      iaTrab = new Worker("/js/ia-worker.js", { type: "module" });
      iaTrab.addEventListener("message", (ev) => {
        const m = ev.data || {}, p = iaPend.get(m.id);
        if (!p) return;
        if (p.aoMsg) p.aoMsg(m);
        if (m.tipo === "fim") { iaPend.delete(m.id); p.ok(m.vetores); }
        else if (m.tipo === "erro") { iaPend.delete(m.id); p.no(new Error(m.msg)); }
      });
      iaTrab.addEventListener("error", () => iaParar(new Error("Não foi possível carregar o modelo de IA. Verifique a conexão e tente de novo.")));
    }
    const id = ++iaSeq;
    return new Promise((ok, no) => { iaPend.set(id, { ok, no, aoMsg }); iaTrab.postMessage({ id, textos }); });
  }
  function iaParar(erro) {
    if (iaTrab) iaTrab.terminate();
    iaTrab = null;
    const e = erro || new Error("cancelado");
    for (const p of iaPend.values()) p.no(e);
    iaPend.clear();
  }
  const rotuloDisp = (d) => (d === "webgpu" ? "placa de vídeo (WebGPU)" : "processador");

  // Texto de uma página, com quebra de linha onde o PDF indica linha nova (para a hifenização ser desfeita depois).
  async function textoPagina(doc, n) {
    const pag = await doc.getPage(n), tc = await pag.getTextContent();
    let s = "", y = null;
    for (const it of tc.items) {
      if (typeof it.str !== "string") continue;
      const yy = it.transform[5];
      if (y !== null && Math.abs(yy - y) > 3 && !/\s$/.test(s)) s += "\n";
      s += it.str; y = yy;
      if (it.hasEOL) { s += "\n"; y = null; }
    }
    pag.cleanup();
    return s;
  }

  const semAtivo = (a, sem) => S.id === "semantica" && S.arq[0] === a && a.sem === sem;
  async function indexarSem() {
    const a = S.arq[0];
    if (!a || (a.sem && (a.sem.fase === "lendo" || a.sem.fase === "indexando"))) return;
    let paginas = seq(1, a.paginas);
    if (String(S.o.faixa || "").trim()) {
      const r = N.intervalos(S.o.faixa, a.paginas);
      if (r.erro) { E.mensagem(r.erro, true); return; }
      paginas = r.paginas.map((i) => i + 1);
    }
    const sem = a.sem = { fase: "lendo", pct: 0, msg: "Lendo o texto do PDF…", trechos: [], vetores: [], semTexto: 0, disp: "", faixa: String(S.o.faixa || "").trim(), paginas: paginas.length };
    S.o.resultados = null; E.mensagem("");
    const redesenhar = (() => { let t = 0; return (forca) => { const agora = Date.now(); if (forca || agora - t > 250) { t = agora; if (semAtivo(a, sem)) E.atualizarPalco(); } }; })();
    redesenhar(true);
    try {
      const doc = await E.docDe(a), textos = [];
      for (let k = 0; k < paginas.length; k++) {
        if (sem.fase === "cancelado") return;
        const t = await textoPagina(doc, paginas[k]);
        if (t.replace(/\s/g, "").length < 20) sem.semTexto++;
        textos.push({ p: paginas[k], texto: t });
        sem.pct = Math.round(((k + 1) / paginas.length) * 8); sem.msg = `Lendo a página ${paginas[k]} (${k + 1} de ${paginas.length})…`; redesenhar();
      }
      sem.trechos = N.dividirEmTrechos(textos, { palavras: 150, sobre: 30 });
      if (!sem.trechos.length) throw new Error("Este PDF não tem texto selecionável (parece escaneado). Use antes a ferramenta OCR PDF e tente de novo.");
      if (sem.trechos.length > LIMITE_TRECHOS) throw new Error(`Este PDF gera ${sem.trechos.length} trechos, mais que o limite de ${LIMITE_TRECHOS} por vez. Informe um intervalo menor em "Páginas a indexar" (por exemplo 1-200).`);
      sem.fase = "indexando"; sem.msg = "Carregando o modelo de IA…"; redesenhar(true);
      const arquivos = new Map();
      sem.vetores = await iaEnviar(sem.trechos.map((x) => "passage: " + x.t), (m) => {
        if (m.tipo === "download") {
          const d = m.p || {};
          if (d.file && d.total) arquivos.set(d.file, [d.loaded || 0, d.total]);
          let x = 0, y = 0; for (const [u, v] of arquivos.values()) { x += u; y += v; }
          if (y) { sem.pct = 8 + Math.round((x / y) * 27); sem.msg = `Baixando o modelo de IA: ${Math.round(x / 1048576)} de ${Math.round(y / 1048576)} MB (só na primeira vez)…`; }
        } else if (m.tipo === "pronto") { sem.disp = m.dispositivo; sem.pct = 35; sem.msg = `Modelo pronto (${rotuloDisp(m.dispositivo)}). Indexando os trechos…`; }
        else if (m.tipo === "progresso") { sem.pct = 35 + Math.round((m.feito / m.total) * 65); sem.msg = `Indexando: ${m.feito} de ${m.total} trechos (${rotuloDisp(sem.disp)})…`; }
        redesenhar();
      });
      sem.fase = "pronto"; sem.pct = 100; sem.msg = "";
    } catch (e) {
      if (sem.fase === "cancelado") return;
      a.sem = null; if (S.id === "semantica" && S.arq[0] === a) E.mensagem(e.message, true);
    }
    if (S.id === "semantica" && S.arq[0] === a) { E.atualizarPalco(); E.atualizarResumo(); }
  }
  function cancelarSem() {
    const a = S.arq[0];
    if (a && a.sem) a.sem.fase = "cancelado";
    if (a) a.sem = null;
    iaParar(); E.mensagem(""); E.atualizarPalco(); E.atualizarResumo();
  }
  async function buscarSem() {
    const a = S.arq[0], o = S.o, q = String(o.consulta || "").trim();
    if (!a || !a.sem || a.sem.fase !== "pronto" || !q) return;
    const sem = a.sem; o.buscando = true; E.mensagem(""); E.atualizarPalco();
    try {
      const [vq] = await iaEnviar(["query: " + q]);
      if (a.sem !== sem) return;
      o.resultados = N.classificar(vq, sem.vetores, o.qtd || 10).map((r) => ({ p: sem.trechos[r.i].p, t: sem.trechos[r.i].t, s: r.s }));
      o.consultaFeita = q;
    } catch (e) { if (e.message !== "cancelado") E.mensagem(e.message, true); }
    o.buscando = false;
    if (S.id === "semantica" && S.arq[0] === a) { E.atualizarPalco(); E.atualizarResumo(); }
  }
  // Texto com as palavras da pergunta (4+ letras) em destaque.
  function comDestaque(texto, q) {
    const span = el("span", "est-sem-txt"), termos = [...new Set(String(q).toLowerCase().match(/\p{L}{4,}/gu) || [])];
    if (!termos.length) { span.textContent = texto; return span; }
    const re = new RegExp("(" + termos.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")", "giu");
    texto.split(re).forEach((parte, i) => { if (i % 2) span.appendChild(el("mark", "", parte)); else if (parte) span.appendChild(document.createTextNode(parte)); });
    return span;
  }
  function palcoSemantica() {
    const o = S.o, a = S.arq[0], sem = a.sem, w = el("div", "est-sem"), p = E.palco;
    w.appendChild(el("p", "est-comp-arq", `${a.file.name} (${pl(a.paginas, "pág.", "págs.")})`));
    if (!sem) {
      w.appendChild(el("p", "est-aviso est-neutro", "Para buscar por significado, o site primeiro cria um índice do texto deste PDF com um modelo de IA que roda no seu navegador. Na primeira vez o modelo é baixado (de 120 a 240 MB) e fica salvo; o seu PDF não sai do computador."));
      w.appendChild(txtBtn("🧠 Indexar o PDF", indexarSem, ""));
    } else if (sem.fase !== "pronto") {
      const pr = el("progress", "est-sem-prog"); pr.max = 100; pr.value = sem.pct; pr.setAttribute("aria-label", "Progresso da indexação");
      w.append(pr, el("p", "est-comp-res", sem.msg), txtBtn("Parar", cancelarSem, "est-b-sec"));
    } else {
      const info = `${pl(sem.trechos.length, "trecho indexado", "trechos indexados")} em ${pl(sem.paginas, "página", "páginas")}${sem.disp ? ` · ${rotuloDisp(sem.disp)}` : ""}.`;
      w.appendChild(el("p", "est-dica", info + (sem.semTexto ? ` ${pl(sem.semTexto, "página sem texto selecionável foi ignorada", "páginas sem texto selecionável foram ignoradas")} (use o OCR para incluí-las).` : "")));
      const f = el("form", "est-sem-form"), inp = el("input"); inp.type = "search"; inp.maxLength = 300; inp.value = o.consulta || ""; inp.setAttribute("aria-label", "Pergunta ou tema da busca");
      inp.placeholder = "Ex.: o que o autor diz sobre a divinização dos reis?";
      inp.addEventListener("input", () => { o.consulta = inp.value; });
      const b = el("button", "est-b", o.buscando ? "Buscando…" : "Buscar"); b.type = "submit"; b.disabled = !!o.buscando;
      f.append(inp, b); f.addEventListener("submit", (e) => { e.preventDefault(); o.consulta = inp.value; buscarSem(); });
      w.appendChild(f);
      const novo = el("div", "est-sem-ac"); novo.append(txtBtn("Indexar de novo", () => { a.sem = null; o.resultados = null; E.atualizarPalco(); E.atualizarResumo(); }, "est-b-sec")); w.appendChild(novo);
      if (o.resultados) {
        if (!o.resultados.length) w.appendChild(el("p", "est-aviso est-neutro", "Nada encontrado."));
        else {
          w.appendChild(el("p", "est-comp-res", `${pl(o.resultados.length, "trecho mais próximo", "trechos mais próximos")} de “${o.consultaFeita}”`));
          const ul = el("ol", "est-sem-lista");
          o.resultados.forEach((r) => {
            const li = el("li", "est-sem-res"), cab = el("div", "est-sem-cab");
            cab.append(el("strong", "", `pág. ${r.p}`), el("span", "est-sem-pts", `similaridade ${r.s.toFixed(2).replace(".", ",")}`));
            li.append(cab, comDestaque(r.t, o.consultaFeita)); ul.appendChild(li);
          });
          w.appendChild(ul);
          w.appendChild(el("p", "est-dica", "Os valores de similaridade do modelo ficam, em geral, entre 0,70 e 0,90: compare-os entre si, não com uma nota de corte. Confira sempre o trecho na página do PDF antes de citar."));
        }
      }
    }
    p.replaceChildren(w);
  }
  FERR.semantica = {
    aceita: "pdf", estagio: "custom", palco: palcoSemantica, rotulo: "Baixar resultados (.md)",
    padrao: () => ({ consulta: "", resultados: null, consultaFeita: "", buscando: false, qtd: 10, faixa: "" }),
    opcoes: () => dica("Pergunte em português, inglês ou espanhol e veja os trechos do PDF que tratam do assunto, mesmo quando não usam as mesmas palavras. Serve para PDFs com texto selecionável; escaneados precisam passar antes pelo OCR.")
      + campo("Quantidade de resultados", seg("qtd", [["5", "5"], ["10", "10"], ["20", "20"]]))
      + campo("Páginas a indexar", `<input type="text" data-k="faixa" value="${esc(S.o.faixa || "")}" maxlength="60" placeholder="todas (ou 1-80, 95)">`, "Para livros grandes, indexe por partes. Vale na próxima indexação."),
    aoMudar: () => false,
    resumo: () => { const a = S.arq[0], sem = a && a.sem; return !sem ? "Indexe o PDF para buscar." : sem.fase !== "pronto" ? "Indexando…" : S.o.resultados ? `${pl(S.o.resultados.length, "resultado", "resultados")} para baixar.` : "Digite uma pergunta e clique em Buscar."; },
    valido: () => (!S.o.resultados || !S.o.resultados.length ? "Faça uma busca antes de baixar os resultados." : ""),
    async executar() {
      const o = S.o, nome = S.arq[0].file.name;
      let md = `# Busca por significado em ${nome}\n\n**Pergunta:** ${o.consultaFeita}\n\n`;
      o.resultados.forEach((r, i) => { md += `## ${i + 1}. página ${r.p}\n\n> ${r.t}\n\n(${nome}, p. ${r.p}; similaridade ${r.s.toFixed(2)})\n\n`; });
      md += `---\nGerado por busca semântica (modelo multilíngue E5) no Kit Pesquisador. Confira cada trecho na página do PDF antes de citar.\n`;
      return [{ nome: `busca-${base()}.md`, dados: utf8(md), mime: "text/markdown" }];
    },
  };

  FERR.comprimir = {
    aceita: "pdf", estagio: "previa", rotulo: "Comprimir PDF",
    padrao: () => ({ nivel: "medio" }),
    opcoes: () => campo("Nível de compressão", seg("nivel", [["leve", "Leve"], ["medio", "Média"], ["forte", "Forte"]])) + dica(S.o.nivel === "leve" ? "Reduz pouco e mantém a qualidade das imagens quase intacta." : S.o.nivel === "forte" ? "Reduz bastante; imagens ficam visivelmente mais leves e menos nítidas." : "Bom equilíbrio entre tamanho e qualidade.") + dica("Recomprime as imagens do PDF. O texto e o layout não mudam. PDFs só com texto quase não diminuem."),
    aoMudar: () => true, resumo: () => `Tamanho atual: ${tamanho(S.arq[0].file.size)}.`, valido: () => "",
    async executar(c) {
      const r = await recomprimirImagens(c.L, S.arq[0].buf, S.o.nivel, c.progresso), orig = S.arq[0].file.size, o = r.bytes.length < orig ? pdf(`${base()}-comprimido.pdf`, r.bytes) : pdf(`${base()}-comprimido.pdf`, S.arq[0].buf);
      o.nota = o.dados.length < orig ? `Reduzido de ${tamanho(orig)} para ${tamanho(o.dados.length)} (${Math.round((1 - o.dados.length / orig) * 100)}% menor; ${r.trocadas} de ${r.total} imagens recomprimidas).` : `O arquivo já está otimizado: não foi possível reduzir (${r.total} imagens analisadas).`;
      return [o];
    },
  };

  // ===================== Reparar =====================
  FERR.reparar = {
    aceita: "pdf", estagio: "previa", rotulo: "Reparar PDF",
    async paginasDe(L, buf) {
      try { return await N.paginasDe(L, buf); } catch (e) { /* tenta o leitor mais tolerante */ }
      const js = await E.pdfjs(), t = js.getDocument({ data: buf.slice() }); try { return (await t.promise).numPages; } catch (e) { throw new Error("o arquivo está danificado demais para abrir."); } finally { t.destroy(); }
    },
    padrao: () => ({ imagens: true }),
    opcoes: () => dica("Reconstrói a estrutura interna do PDF (índice, tabela de referências e páginas), o que resolve a maioria dos arquivos que não abrem direito ou dão erro em alguns leitores.") + `<label class="est-check-l"><input type="checkbox" data-k="imagens"${S.o.imagens ? " checked" : ""}> Se não for possível reparar, recriar o PDF a partir de imagens das páginas (perde o texto selecionável)</label>`,
    aoMudar: () => false, resumo: () => `${pl(total(), "página", "páginas")} encontradas.`, valido: () => "",
    async executar(c) {
      const L = c.L;
      try {
        const src = await L.PDFDocument.load(S.arq[0].buf, { ignoreEncryption: true, throwOnInvalidObject: false, updateMetadata: false }), out = await L.PDFDocument.create();
        for (const p of await out.copyPages(src, seq(0, src.getPageCount() - 1))) out.addPage(p);
        if (!out.getPageCount()) throw new Error("sem páginas");
        const o = pdf(`${base()}-reparado.pdf`, await out.save()); o.nota = `${pl(out.getPageCount(), "página recuperada", "páginas recuperadas")} com a estrutura refeita.`; return [o];
      } catch (e) {
        if (!S.o.imagens) throw new Error("Não foi possível reparar a estrutura do arquivo. Marque a opção de recriar a partir de imagens para tentar de outro jeito.");
      }
      const d = await E.docDe(S.arq[0]), out = await L.PDFDocument.create();
      for (let i = 1; i <= d.numPages; i++) {
        c.progresso(`Recuperando a página ${i} de ${d.numPages}…`);
        const pag = await d.getPage(i), v0 = pag.getViewport({ scale: 1 }), vp = pag.getViewport({ scale: 150 / 72 }), cv = document.createElement("canvas"); cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height);
        const g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height); await pag.render({ canvasContext: g, viewport: vp, background: "#ffffff" }).promise;
        const blob = await new Promise((r) => cv.toBlob(r, "image/jpeg", 0.88)), img = await out.embedJpg(new Uint8Array(await blob.arrayBuffer()));
        out.addPage([v0.width, v0.height]).drawImage(img, { x: 0, y: 0, width: v0.width, height: v0.height }); pag.cleanup();
      }
      const o = pdf(`${base()}-reparado.pdf`, await out.save()); o.nota = "A estrutura original não pôde ser recuperada; o PDF foi recriado a partir de imagens das páginas."; return [o];
    },
  };
})();
