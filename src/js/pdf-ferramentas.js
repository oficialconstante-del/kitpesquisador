/* Interface das Ferramentas PDF. Os arquivos são processados no próprio navegador (pdf-lib e PDF.js);
   nada é enviado a servidor. A lógica de cada operação está em pdf-nucleo.js. */
(function () {
  const N = window.KPPdfNucleo;
  if (!N) return;
  const $ = (s, r = document) => r.querySelector(s);
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };

  // Bibliotecas carregadas só quando a primeira ferramenta é usada.
  let pLib = null, pJs = null;
  const lib = () => pLib || (pLib = new Promise((ok, no) => {
    if (window.PDFLib) return ok(window.PDFLib);
    const s = document.createElement("script");
    s.src = "/vendor/pdf-lib.min.js";
    s.onload = () => ok(window.PDFLib);
    s.onerror = () => { pLib = null; no(new Error("Não foi possível carregar a biblioteca de PDF. Verifique a conexão.")); };
    document.head.appendChild(s);
  }));
  const pdfjs = () => pJs || (pJs = import("/vendor/pdfjs/pdf.min.mjs").then((m) => { m.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs/pdf.worker.min.mjs"; return m; }).catch((e) => { pJs = null; throw new Error("Não foi possível carregar o leitor de PDF. Verifique a conexão."); }));

  const bytes = async (arq) => new Uint8Array(await arq.file.arrayBuffer());
  const opcao = (v, t, sel) => `<option value="${v}"${sel ? " selected" : ""}>${t}</option>`;
  const campo = (id, rotulo, ctl, dica) => `<div class="pdf-campo"><label for="${id}">${rotulo}</label>${ctl}${dica ? `<small>${dica}</small>` : ""}</div>`;
  const num = (id, v, min, max, passo) => `<input id="${id}" type="number" value="${v}" min="${min}"${max ? ` max="${max}"` : ""} step="${passo || 1}">`;
  const val = (id) => $("#" + id).value;
  const total = (c) => c.arquivos[0].paginas;
  const pdf = (nome, dados) => ({ nome, dados, mime: "application/pdf" });
  const base = (c) => N.nomeBase(c.arquivos[0].file.name);
  const lerPaginas = (c, id) => { const r = N.intervalos(val(id), total(c)); if (r.erro) throw new Error(r.erro); return r.paginas; };

  // Cada ferramenta: tipo de arquivo, se aceita vários, opções (HTML) e a função que gera os arquivos de saída.
  const FERR = {
    juntar: {
      aceita: "pdf", multi: true, min: 2, rotuloBotao: "Juntar PDFs", dica: "Adicione os PDFs e use ▲ ▼ para definir a ordem.",
      async executar(c) { return [pdf("juntado.pdf", await N.juntar(c.L, await Promise.all(c.arquivos.map(bytes))))]; },
    },
    dividir: {
      aceita: "pdf", rotuloBotao: "Dividir PDF",
      opcoes: () => campo("o-modo", "Como dividir", `<select id="o-modo">${opcao("cada", "Cada página em um arquivo")}${opcao("n", "A cada N páginas")}${opcao("faixas", "Por intervalos")}</select>`) +
        `<div id="o-n-c">${campo("o-n", "Páginas por arquivo", num("o-n", 5, 1))}</div>` +
        `<div id="o-faixas-c">${campo("o-faixas", "Intervalos", `<input id="o-faixas" type="text" placeholder="1-3, 4-6, 7-">`, "Cada trecho separado por vírgula vira um arquivo.")}</div>`,
      ligar() { const m = $("#o-modo"), f = () => { $("#o-n-c").hidden = m.value !== "n"; $("#o-faixas-c").hidden = m.value !== "faixas"; }; m.addEventListener("change", f); f(); },
      async executar(c) {
        const t = total(c), modo = val("o-modo");
        const r = modo === "cada" ? N.gruposDeN(1, t) : modo === "n" ? N.gruposDeN(val("o-n"), t) : N.gruposPorTexto(val("o-faixas"), t);
        if (r.erro) throw new Error(r.erro);
        const origem = await bytes(c.arquivos[0]), saidas = [];
        for (let i = 0; i < r.grupos.length; i++) {
          c.progresso(`Gerando arquivo ${i + 1} de ${r.grupos.length}…`);
          saidas.push(pdf(`${base(c)}-parte-${i + 1}.pdf`, await N.extrair(c.L, origem, r.grupos[i])));
        }
        return saidas;
      },
    },
    remover: {
      aceita: "pdf", rotuloBotao: "Remover páginas",
      opcoes: () => campo("o-pag", "Páginas a remover", `<input id="o-pag" type="text" placeholder="2, 5-7">`, "Use números e intervalos separados por vírgula."),
      async executar(c) { return [pdf(`${base(c)}-sem-paginas.pdf`, await N.remover(c.L, await bytes(c.arquivos[0]), lerPaginas(c, "o-pag")))]; },
    },
    extrair: {
      aceita: "pdf", rotuloBotao: "Extrair páginas",
      opcoes: () => campo("o-pag", "Páginas a extrair", `<input id="o-pag" type="text" placeholder="1-3, 8">`, "As páginas saem na ordem em que você as digitar."),
      async executar(c) { return [pdf(`${base(c)}-extraido.pdf`, await N.extrair(c.L, await bytes(c.arquivos[0]), lerPaginas(c, "o-pag")))]; },
    },
    organizar: {
      aceita: "pdf", rotuloBotao: "Gerar PDF organizado", dica: "Reordene com ◀ ▶, gire com ⟳ e descarte com ✕.",
      async executar(c) {
        if (!estado.org) throw new Error("Aguarde as miniaturas aparecerem.");
        return [pdf(`${base(c)}-organizado.pdf`, await N.organizar(c.L, await bytes(c.arquivos[0]), estado.org.itens))];
      },
    },
    rodar: {
      aceita: "pdf", rotuloBotao: "Girar PDF",
      opcoes: () => campo("o-graus", "Girar", `<select id="o-graus">${opcao("90", "90° para a direita")}${opcao("180", "180°")}${opcao("-90", "90° para a esquerda")}</select>`) +
        campo("o-pag", "Páginas (opcional)", `<input id="o-pag" type="text" placeholder="Vazio = todas">`, "Exemplo: 2, 4-6."),
      async executar(c) {
        const ind = val("o-pag").trim() ? lerPaginas(c, "o-pag") : null;
        return [pdf(`${base(c)}-girado.pdf`, await N.rodar(c.L, await bytes(c.arquivos[0]), Number(val("o-graus")), ind))];
      },
    },
    numerar: {
      aceita: "pdf", rotuloBotao: "Inserir números",
      opcoes: () => campo("o-pos", "Posição", `<select id="o-pos">${opcao("baixo-centro", "Rodapé, centro")}${opcao("baixo-direita", "Rodapé, direita")}${opcao("baixo-esquerda", "Rodapé, esquerda")}${opcao("topo-centro", "Topo, centro")}${opcao("topo-direita", "Topo, direita")}${opcao("topo-esquerda", "Topo, esquerda")}</select>`) +
        campo("o-fmt", "Formato", `<select id="o-fmt">${opcao("numero", "1")}${opcao("pagina", "Página 1")}${opcao("de", "1 de N")}${opcao("pagina-de", "Página 1 de N")}</select>`) +
        campo("o-primeira", "Começar na página", num("o-primeira", 1, 1), "Use 2 para não numerar a capa.") +
        campo("o-inicio", "Primeiro número", num("o-inicio", 1, 0)) + campo("o-tam", "Tamanho da letra", num("o-tam", 11, 6, 40)),
      async executar(c) {
        return [pdf(`${base(c)}-numerado.pdf`, await N.numerar(c.L, await bytes(c.arquivos[0]), { posicao: val("o-pos"), formato: val("o-fmt"), primeira: val("o-primeira"), inicio: val("o-inicio"), tamanho: val("o-tam") }))];
      },
    },
    marca: {
      aceita: "pdf", rotuloBotao: "Inserir marca d'água",
      opcoes: () => campo("o-texto", "Texto", `<input id="o-texto" type="text" value="CONFIDENCIAL" maxlength="60">`) +
        campo("o-tam", "Tamanho da letra", num("o-tam", 60, 10, 200)) +
        campo("o-ang", "Inclinação", `<select id="o-ang">${opcao("45", "Diagonal", true)}${opcao("0", "Horizontal")}${opcao("90", "Vertical")}</select>`) +
        campo("o-opac", "Opacidade (%)", num("o-opac", 25, 5, 100, 5)) +
        campo("o-cor", "Cor", `<select id="o-cor">${opcao("128,128,128", "Cinza")}${opcao("200,30,30", "Vermelho")}${opcao("30,70,160", "Azul")}${opcao("0,0,0", "Preto")}</select>`),
      async executar(c) {
        return [pdf(`${base(c)}-marca.pdf`, await N.marcaDagua(c.L, await bytes(c.arquivos[0]), { texto: val("o-texto"), tamanho: val("o-tam"), angulo: val("o-ang"), opacidade: Number(val("o-opac")) / 100, cor: val("o-cor") }))];
      },
    },
    recortar: {
      aceita: "pdf", rotuloBotao: "Recortar PDF",
      opcoes: () => `<p class="pdf-dica">Informe quanto cortar de cada borda, em milímetros. O corte vale para todas as páginas.</p>` +
        campo("o-topo", "Topo (mm)", num("o-topo", 0, 0, 500, 0.5)) + campo("o-base", "Base (mm)", num("o-base", 0, 0, 500, 0.5)) +
        campo("o-esq", "Esquerda (mm)", num("o-esq", 0, 0, 500, 0.5)) + campo("o-dir", "Direita (mm)", num("o-dir", 0, 0, 500, 0.5)),
      async executar(c) {
        return [pdf(`${base(c)}-recortado.pdf`, await N.recortar(c.L, await bytes(c.arquivos[0]), { topo: val("o-topo"), base: val("o-base"), esq: val("o-esq"), dir: val("o-dir") }))];
      },
    },
    "jpg-para-pdf": {
      aceita: "img", multi: true, min: 1, rotuloBotao: "Criar PDF", dica: "Use ▲ ▼ para definir a ordem das páginas.",
      opcoes: () => campo("o-tam", "Tamanho da página", `<select id="o-tam">${opcao("a4", "A4 (ajusta a imagem)")}${opcao("original", "Tamanho da imagem")}</select>`) + campo("o-margem", "Margem (mm)", num("o-margem", 10, 0, 50)),
      async executar(c) {
        const imgs = [];
        for (let i = 0; i < c.arquivos.length; i++) { c.progresso(`Lendo imagem ${i + 1} de ${c.arquivos.length}…`); imgs.push(await imagemParaBytes(c.arquivos[i].file)); }
        return [pdf("imagens.pdf", await N.imagensParaPdf(c.L, imgs, { tamanho: val("o-tam"), margem: val("o-margem") }))];
      },
    },
    "pdf-para-jpg": {
      aceita: "pdf", rotuloBotao: "Converter em imagens", semLib: true,
      opcoes: () => campo("o-dpi", "Resolução", `<select id="o-dpi">${opcao("100", "100 dpi (leve)")}${opcao("150", "150 dpi", true)}${opcao("200", "200 dpi")}${opcao("300", "300 dpi (impressão)")}</select>`) +
        campo("o-fmt", "Formato", `<select id="o-fmt">${opcao("jpg", "JPG")}${opcao("png", "PNG")}</select>`),
      async executar(c) {
        const js = await pdfjs(), dpi = Number(val("o-dpi")), png = val("o-fmt") === "png";
        const tarefa = js.getDocument({ data: await bytes(c.arquivos[0]), standardFontDataUrl: "/vendor/pdfjs/standard_fonts/" });
        const doc = await tarefa.promise;
        const saidas = [], nz = String(doc.numPages).length;
        for (let i = 1; i <= doc.numPages; i++) {
          c.progresso(`Convertendo página ${i} de ${doc.numPages}…`);
          const pag = await doc.getPage(i), vp = pag.getViewport({ scale: dpi / 72 });
          const cv = document.createElement("canvas"); cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height);
          const cx = cv.getContext("2d"); cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
          await pag.render({ canvasContext: cx, viewport: vp, background: "#ffffff" }).promise;
          const blob = await new Promise((r) => cv.toBlob(r, png ? "image/png" : "image/jpeg", 0.92));
          saidas.push({ nome: `${base(c)}-pag-${String(i).padStart(nz, "0")}.${png ? "png" : "jpg"}`, dados: new Uint8Array(await blob.arrayBuffer()), mime: png ? "image/png" : "image/jpeg" });
          pag.cleanup();
        }
        await tarefa.destroy();
        return saidas;
      },
    },
  };

  // Fotos podem ter orientação gravada no arquivo (EXIF): passar pelo canvas já a aplica. PNG é mantido sem perdas.
  async function imagemParaBytes(file) {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const png = file.type === "image/png";
    const cv = document.createElement("canvas"); cv.width = bmp.width; cv.height = bmp.height;
    const cx = cv.getContext("2d");
    if (!png) { cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height); }
    cx.drawImage(bmp, 0, 0);
    const blob = await new Promise((r) => cv.toBlob(r, png ? "image/png" : "image/jpeg", 0.95));
    return { dados: new Uint8Array(await blob.arrayBuffer()), tipo: png ? "png" : "jpg" };
  }

  const estado = { id: null, arquivos: [], saidas: [], org: null, ocupado: false, seq: 0 };
  let painel, zona, lista, areaOpcoes, orgGrade, botao, status, saidasEl, entrada, titulo, desc, dicaEl;

  function mensagem(texto, erro) { status.textContent = texto || ""; status.className = "pdf-status" + (erro ? " erro" : ""); }
  function limparSaidas() { estado.saidas = []; saidasEl.replaceChildren(); }

  function baixar(nome, dados, mime) {
    const url = URL.createObjectURL(new Blob([dados], { type: mime }));
    const a = document.createElement("a"); a.href = url; a.download = nome;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    if (window.kpEvento) window.kpEvento("pdf-baixar-" + estado.id);
  }
  function visualizar(dados, mime) {
    const url = URL.createObjectURL(new Blob([dados], { type: mime }));
    window.open(url, "_blank", "noopener");
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  }

  function mostrarSaidas() {
    saidasEl.replaceChildren();
    const f = FERR[estado.id];
    const cab = el("h3", "", estado.saidas.length > 1 ? `Pronto: ${estado.saidas.length} arquivos` : "Pronto");
    saidasEl.appendChild(cab);
    if (estado.saidas.length > 1) {
      const z = el("button", "botao botao-pdf", "↓ Baixar tudo (.zip)");
      z.type = "button";
      z.addEventListener("click", () => baixar(`${base({ arquivos: estado.arquivos })}-${estado.id}.zip`, N.criarZip(estado.saidas.map((s) => ({ nome: s.nome, dados: s.dados }))), "application/zip"));
      saidasEl.appendChild(z);
    }
    const ul = el("ul", "pdf-saidas");
    for (const s of estado.saidas) {
      const li = el("li");
      li.appendChild(el("span", "pdf-nome", s.nome));
      li.appendChild(el("span", "pdf-tam", N.formatarTamanho(s.dados.length)));
      const b = el("button", "botao botao-pdf botao-pequeno", "↓ Baixar"); b.type = "button";
      b.addEventListener("click", () => baixar(s.nome, s.dados, s.mime));
      const v = el("button", "botao botao-secundario botao-pequeno", "Visualizar"); v.type = "button";
      v.addEventListener("click", () => visualizar(s.dados, s.mime));
      li.append(b, v);
      ul.appendChild(li);
    }
    saidasEl.appendChild(ul);
    if (f) saidasEl.appendChild(el("p", "pdf-dica", "Seus arquivos não saíram do seu computador."));
  }

  function desenharLista() {
    lista.replaceChildren();
    const f = FERR[estado.id];
    estado.arquivos.forEach((a, i) => {
      const li = el("li");
      li.appendChild(el("span", "pdf-nome", a.file.name));
      li.appendChild(el("span", "pdf-tam", [N.formatarTamanho(a.file.size), a.paginas ? `${a.paginas} pág.` : ""].filter(Boolean).join(" · ")));
      const mk = (t, rot, fn, off) => { const b = el("button", "pdf-mini", t); b.type = "button"; b.title = rot; b.setAttribute("aria-label", rot); b.disabled = !!off; b.addEventListener("click", fn); li.appendChild(b); };
      if (f.multi) {
        mk("▲", "Mover para cima", () => mover(i, -1), i === 0);
        mk("▼", "Mover para baixo", () => mover(i, 1), i === estado.arquivos.length - 1);
      }
      mk("✕", "Remover da lista", () => { estado.arquivos.splice(i, 1); aoMudarArquivos(); });
      lista.appendChild(li);
    });
    zona.classList.toggle("tem-arquivo", estado.arquivos.length > 0);
  }
  function mover(i, d) { const [a] = estado.arquivos.splice(i, 1); estado.arquivos.splice(i + d, 0, a); desenharLista(); limparSaidas(); }

  function aoMudarArquivos() {
    limparSaidas(); mensagem("");
    estado.org = null; orgGrade.replaceChildren();
    desenharLista();
    const tem = estado.arquivos.length > 0;
    areaOpcoes.hidden = botao.hidden = !tem;
    if (tem && estado.id === "organizar") montarOrganizador();
  }

  async function adicionar(arquivos) {
    const f = FERR[estado.id];
    const lista = [...arquivos];
    const bons = lista.filter((a) => f.aceita === "pdf" ? (a.type === "application/pdf" || /\.pdf$/i.test(a.name)) : /^image\//.test(a.type));
    if (bons.length < lista.length) mensagem(f.aceita === "pdf" ? "Só arquivos PDF são aceitos aqui." : "Só imagens (JPG, PNG, WebP…) são aceitas aqui.", true);
    if (!bons.length) return;
    if (!f.multi) estado.arquivos = [];
    mensagem("Lendo arquivo…");
    try {
      const L = f.aceita === "pdf" ? await lib() : null;
      for (const file of f.multi ? bons : bons.slice(0, 1)) {
        let paginas = 0;
        if (L) { try { paginas = await N.paginasDe(L, new Uint8Array(await file.arrayBuffer())); } catch (e) { mensagem(`${file.name}: ${e.message}`, true); continue; } }
        estado.arquivos.push({ file, paginas });
      }
      aoMudarArquivos();
      if (!status.classList.contains("erro")) mensagem("");
    } catch (e) { mensagem(e.message, true); }
  }

  // ---------- Organizar: miniaturas das páginas ----------
  async function montarOrganizador() {
    const seq = ++estado.seq, arq = estado.arquivos[0];
    mensagem("Gerando miniaturas…");
    try {
      const js = await pdfjs();
      const tarefa = js.getDocument({ data: new Uint8Array(await arq.file.arrayBuffer()), standardFontDataUrl: "/vendor/pdfjs/standard_fonts/" });
      const doc = await tarefa.promise;
      const miniaturas = [];
      estado.org = { itens: Array.from({ length: doc.numPages }, (_, i) => ({ origem: i, rot: 0 })), miniaturas };
      for (let i = 1; i <= doc.numPages; i++) {
        if (seq !== estado.seq) return;
        const pag = await doc.getPage(i), vp0 = pag.getViewport({ scale: 1 }), vp = pag.getViewport({ scale: 140 / Math.max(vp0.width, vp0.height) });
        const cv = document.createElement("canvas"); cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height);
        const cx = cv.getContext("2d"); cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
        await pag.render({ canvasContext: cx, viewport: vp, background: "#ffffff" }).promise;
        miniaturas[i - 1] = { url: cv.toDataURL("image/jpeg", 0.7), rot: pag.rotate };
        pag.cleanup();
        if (i % 6 === 0 || i === doc.numPages) desenharOrganizador();
      }
      await tarefa.destroy();
      mensagem("");
      desenharOrganizador();
    } catch (e) { mensagem(e.message, true); }
  }
  function desenharOrganizador() {
    const o = estado.org; if (!o) return;
    orgGrade.replaceChildren();
    o.itens.forEach((it, k) => {
      const m = o.miniaturas[it.origem]; if (!m) return;
      const li = el("li", "pdf-pagina");
      const img = el("img"); img.src = m.url; img.alt = `Página ${it.origem + 1}`; img.style.transform = `rotate(${it.rot}deg)`;
      const caixa = el("div", "pdf-miniatura"); caixa.appendChild(img);
      const barra = el("div", "pdf-barra");
      const mk = (t, rot, fn, off) => { const b = el("button", "pdf-mini", t); b.type = "button"; b.title = rot; b.setAttribute("aria-label", `${rot} (página ${it.origem + 1})`); b.disabled = !!off; b.addEventListener("click", () => { fn(); limparSaidas(); desenharOrganizador(); }); barra.appendChild(b); };
      mk("◀", "Mover para a esquerda", () => { [o.itens[k - 1], o.itens[k]] = [o.itens[k], o.itens[k - 1]]; }, k === 0);
      mk("⟳", "Girar 90°", () => { it.rot = (it.rot + 90) % 360; });
      mk("✕", "Descartar página", () => { o.itens.splice(k, 1); }, o.itens.length === 1);
      mk("▶", "Mover para a direita", () => { [o.itens[k + 1], o.itens[k]] = [o.itens[k], o.itens[k + 1]]; }, k === o.itens.length - 1);
      li.append(caixa, el("span", "pdf-num", String(it.origem + 1)), barra);
      orgGrade.appendChild(li);
    });
  }

  async function processar() {
    if (estado.ocupado) return;
    const f = FERR[estado.id];
    if (estado.arquivos.length < (f.min || 1)) { mensagem(`Adicione ao menos ${f.min || 1} arquivo(s).`, true); return; }
    estado.ocupado = true; botao.disabled = true; limparSaidas(); mensagem("Processando…");
    try {
      const L = await lib();
      const saidas = await f.executar({ L, arquivos: estado.arquivos, progresso: mensagem });
      estado.saidas = saidas.map((s) => ({ ...s, dados: s.dados instanceof Uint8Array ? s.dados : new Uint8Array(s.dados) }));
      mensagem("");
      mostrarSaidas();
      if (window.kpEvento) window.kpEvento("pdf-processar-" + estado.id);
    } catch (e) { mensagem(e && e.message ? e.message : "Não foi possível concluir.", true); }
    estado.ocupado = false; botao.disabled = false;
  }

  function abrir(id, rolar) {
    const f = FERR[id]; if (!f) return;
    estado.id = id; estado.arquivos = []; estado.org = null; estado.seq++;
    const card = $(`.pdf-card[data-id="${id}"]`);
    document.querySelectorAll(".pdf-card").forEach((c) => c.classList.toggle("ativo", c === card));
    titulo.textContent = card.dataset.titulo; desc.textContent = card.dataset.desc;
    dicaEl.textContent = f.dica || "";
    entrada.multiple = !!f.multi;
    entrada.accept = f.aceita === "pdf" ? "application/pdf,.pdf" : "image/*";
    $(".pdf-zona-texto", zona).textContent = f.multi ? (f.aceita === "pdf" ? "Escolher PDFs ou arraste-os para cá" : "Escolher imagens ou arraste-as para cá") : "Escolher o PDF ou arraste-o para cá";
    areaOpcoes.innerHTML = f.opcoes ? f.opcoes() : "";
    if (f.ligar) f.ligar();
    botao.textContent = f.rotuloBotao;
    limparSaidas(); mensagem(""); orgGrade.replaceChildren(); entrada.value = "";
    painel.hidden = false; aoMudarArquivos();
    try { history.replaceState(null, "", "#" + id); } catch (e) {}
    if (rolar) painel.scrollIntoView({ behavior: "smooth", block: "start" });
    if (window.kpEvento) window.kpEvento("pdf-abrir-" + id);
  }

  document.addEventListener("DOMContentLoaded", () => {
    painel = $("#pdf-painel"); if (!painel) return;
    titulo = $("#pdf-titulo"); desc = $("#pdf-desc"); dicaEl = $("#pdf-dica"); zona = $("#pdf-zona"); entrada = $("#pdf-entrada");
    lista = $("#pdf-arquivos"); areaOpcoes = $("#pdf-opcoes"); orgGrade = $("#pdf-org"); botao = $("#pdf-processar");
    status = $("#pdf-status"); saidasEl = $("#pdf-saidas");
    document.querySelectorAll(".pdf-card").forEach((c) => c.addEventListener("click", () => abrir(c.dataset.id, true)));
    entrada.addEventListener("change", () => { adicionar(entrada.files); entrada.value = ""; });
    ["dragenter", "dragover"].forEach((ev) => zona.addEventListener(ev, (e) => { e.preventDefault(); zona.classList.add("arrastando"); }));
    ["dragleave", "drop"].forEach((ev) => zona.addEventListener(ev, (e) => { e.preventDefault(); zona.classList.remove("arrastando"); }));
    zona.addEventListener("drop", (e) => adicionar(e.dataTransfer.files));
    botao.addEventListener("click", processar);
    $("#pdf-fechar").addEventListener("click", () => { painel.hidden = true; estado.id = null; document.querySelectorAll(".pdf-card").forEach((c) => c.classList.remove("ativo")); try { history.replaceState(null, "", location.pathname); } catch (e) {} });
    const h = location.hash.slice(1);
    if (FERR[h]) abrir(h, false);
    window.addEventListener("hashchange", () => { const n = location.hash.slice(1); if (FERR[n] && n !== estado.id) abrir(n, true); });
  });
})();
