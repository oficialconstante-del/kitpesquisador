/* Buscador: recursos de interface que ficam por cima do buscador.js (acordeões, perfis de bases, compatibilidade
   de filtros, histórico de buscas, operadores booleanos, tooltips).
   Usa as funções do buscador.js (mesmo escopo global); tudo roda no navegador e só grava no localStorage. */
document.addEventListener("DOMContentLoaded", function () {
  const form = document.getElementById("busca");
  if (!form || typeof normalizarParametros !== "function") return;
  const $ = (id) => document.getElementById(id);
  const HIST = "kp_historico_buscas";
  const todasFontes = () => Array.from(form.querySelectorAll("#fontes input"));
  const marcadas = () => todasFontes().filter((i) => i.checked).map((i) => i.value);
  const ler = (k, padrao) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? padrao : v; } catch (e) { return padrao; } };
  const gravar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sem armazenamento */ } };
  const aviso = (btn, t) => { const r = btn.textContent; btn.textContent = t; setTimeout(() => (btn.textContent = r), 1800); };

  /* ---------- Acordeões ---------- */
  function alternar(botao, abrir) {
    const painel = $(botao.getAttribute("aria-controls"));
    const aberto = abrir == null ? botao.getAttribute("aria-expanded") !== "true" : abrir;
    botao.setAttribute("aria-expanded", String(aberto));
    if (painel) painel.hidden = !aberto;
  }
  document.querySelectorAll(".acordeao-botao").forEach((b) => b.addEventListener("click", () => alternar(b)));

  // Abre sozinhos os grupos que já têm algum filtro ativo (por exemplo, vindo da URL).
  function abrirAtivos() {
    document.querySelectorAll(".acordeao").forEach((ac) => {
      const botao = ac.querySelector(".acordeao-botao");
      if (botao.id === "ac-bases-b") return;
      const ativo = Array.from(ac.querySelectorAll("input, select")).some((c) => {
        if (c.type === "checkbox") return c.id === "retr" ? !c.checked : c.checked;
        return c.id !== "kwop" && c.value !== "" && c.value !== c.defaultValue && c.id !== "n" && c.id !== "ord" ? true : (c.id === "n" || c.id === "ord") && c.selectedIndex > 0;
      });
      if (ativo) alternar(botao, true);
    });
    if (marcadas().join() !== "openalex") alternar($("ac-bases-b"), true);
  }

  /* ---------- Perfis de bases ---------- */
  const PERFIS = {
    padrao: ["openalex"],
    brasil: ["bdtd", "oasisbr", "openalex"],
    saude: ["europepmc", "openalex"],
    livros: ["openlibrary", "internetarchive"],
    limpar: ["openalex"],
  };
  function aplicarFontes(lista) {
    const todas = todasFontes();
    todas.forEach((i) => { i.checked = lista.includes(i.value); });
    if (todas[0]) todas[0].dispatchEvent(new Event("change", { bubbles: true })); // o buscador.js atualiza avisos e filtros
    atualizarPerfis();
  }
  function atualizarPerfis() {
    const atual = marcadas().slice().sort().join();
    const todas = todasFontes().map((i) => i.value).sort().join();
    document.querySelectorAll("[data-preset]").forEach((b) => {
      const alvo = b.dataset.preset === "todas" ? todas : (PERFIS[b.dataset.preset] || []).slice().sort().join();
      b.classList.toggle("ativo", b.dataset.preset !== "limpar" && alvo === atual);
      b.setAttribute("aria-pressed", String(b.classList.contains("ativo")));
    });
    const n = $("ac-bases-n");
    const q = marcadas().length;
    if (n) n.textContent = `${q} marcada${q === 1 ? "" : "s"}`;
  }
  document.querySelectorAll("[data-preset]").forEach((b) => b.addEventListener("click", () => {
    const k = b.dataset.preset;
    aplicarFontes(k === "todas" ? todasFontes().map((i) => i.value) : PERFIS[k]);
  }));

  /* ---------- Compatibilidade dos filtros com as bases marcadas ---------- */
  // Em vez de repetir a lista de filtros de cada base, pergunta ao próprio buscador.js se a base ignoraria o filtro.
  const AMOSTRAS = {
    tit: { tit: "teste" }, kw: { kw: "um, dois" }, aut: { aut: "Silva" }, pub: { pub: "Revista" },
    issn: { issn: "0378-5955" }, isbn: { isbn: "9780306406157" }, orcid: { orcid: "0000-0002-1825-0097" },
    inst: { inst: "Universidade" }, fomento: { fomento: "CAPES" }, mincit: { mincit: 5 }, rev: { rev: true }, tipo: { tipo: "artigo" },
  };
  function baseSuporta(fonte, chave) {
    try {
      const base = normalizarParametros({ q: "teste", fontes: [fonte] });
      const comp = normalizarParametros({ q: "teste", fontes: [fonte], ...AMOSTRAS[chave] });
      if (chave === "mincit" || chave === "rev") return planejarFontes(comp).fontes.length > 0;
      return filtrosIgnorados({ ...comp, fonte }).length <= filtrosIgnorados({ ...base, fonte }).length;
    } catch (e) { return true; }
  }
  const caixaDe = (el) => el.closest(".grade-filtros > div, label.marcador");
  const NOMES_CAMPO = { tit: "título", kw: "palavras-chave", aut: "autor", pub: "publicação", issn: "ISSN", isbn: "ISBN", orcid: "ORCID", inst: "instituição", fomento: "agência de fomento", mincit: "mínimo de citações", rev: "revisão por pares", tipo: "tipo" };
  function atualizarCompatibilidade() {
    const fs = marcadas();
    for (const chave of Object.keys(AMOSTRAS)) {
      const el = $(chave); if (!el) continue;
      const ok = !fs.length || fs.some((f) => baseSuporta(f, chave));
      const caixa = caixaDe(el);
      el.disabled = !ok;
      if (chave === "kw" && $("kwop")) $("kwop").disabled = !ok;
      if (caixa) {
        caixa.classList.toggle("campo-indisponivel", !ok);
        caixa.title = ok ? "" : `Nenhuma das bases marcadas oferece o filtro de ${NOMES_CAMPO[chave]}. Marque outra base para usá-lo.`;
      }
    }
    // Os filtros que o buscador.js já desabilita (idioma, área, acesso aberto, instituição no Brasil, campo e ordem) também ficam esmaecidos.
    for (const id of ["idioma", "area", "oa", "br", "campo", "ord"]) {
      const el = $(id); if (!el) continue;
      const caixa = caixaDe(el);
      if (caixa) { caixa.classList.toggle("campo-indisponivel", el.disabled); caixa.title = el.disabled ? "Nenhuma das bases marcadas oferece este filtro. Marque outra base para usá-lo." : ""; }
    }
  }
  form.addEventListener("change", (e) => {
    if (e.target.closest("#fontes")) { atualizarPerfis(); atualizarCompatibilidade(); }
  });

  /* ---------- Tooltips (toque e teclado) ---------- */
  document.querySelectorAll(".ajuda").forEach((a) => {
    const b = a.querySelector(".ajuda-botao");
    b.addEventListener("click", (e) => { e.preventDefault(); a.classList.toggle("aberta"); });
    b.addEventListener("keydown", (e) => { if (e.key === "Escape") a.classList.remove("aberta"); });
    b.addEventListener("blur", () => a.classList.remove("aberta"));
  });

  /* ---------- Operadores booleanos ---------- */
  const q = $("q");
  form.querySelectorAll("[data-op]").forEach((b) => b.addEventListener("click", () => {
    const ini = q.selectionStart == null ? q.value.length : q.selectionStart;
    const fim = q.selectionEnd == null ? ini : q.selectionEnd;
    const sel = q.value.slice(ini, fim);
    let texto = b.dataset.op, cursor;
    if (texto === '""') { texto = `"${sel}"`; cursor = sel ? ini + texto.length : ini + 1; }
    else {
      if (ini === 0 || /\s$/.test(q.value.slice(0, ini))) texto = texto.replace(/^ /, "");
      texto = texto + sel;
      cursor = ini + texto.length;
    }
    q.value = q.value.slice(0, ini) + texto + q.value.slice(fim);
    q.focus(); q.setSelectionRange(cursor, cursor);
    q.dispatchEvent(new Event("input", { bubbles: true }));
  }));

  /* ---------- Histórico de buscas ---------- */
  const caixaHist = $("buscas-recentes"), chips = $("recentes-chips");
  function desenharHistorico() {
    const lista = ler(HIST, []).filter((h) => h && h.q);
    chips.textContent = "";
    caixaHist.hidden = !lista.length;
    for (const h of lista) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "chip-recente"; b.textContent = h.q;
      b.title = `Repetir a busca em ${(h.fontes || []).length} base(s)`;
      b.addEventListener("click", () => {
        q.value = h.q;
        if (h.fontes && h.fontes.length) aplicarFontes(h.fontes);
        q.dispatchEvent(new Event("input", { bubbles: true }));
        form.requestSubmit();
      });
      chips.appendChild(b);
    }
  }
  form.addEventListener("submit", () => {
    const termo = q.value.trim();
    if (!termo) return;
    const fontes = marcadas();
    const lista = ler(HIST, []).filter((h) => h && !(h.q === termo && (h.fontes || []).join() === fontes.join()));
    lista.unshift({ q: termo, fontes });
    gravar(HIST, lista.slice(0, 10));
    desenharHistorico();
  });
  $("recentes-limpar").addEventListener("click", () => { try { localStorage.removeItem(HIST); } catch (e) { /* ok */ } desenharHistorico(); });

  /* ---------- Início ---------- */
  desenharHistorico();
  atualizarPerfis();
  atualizarCompatibilidade();
  abrirAtivos();
});
