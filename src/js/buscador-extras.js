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

  // Um campo conta como filtro ativo quando difere do padrão.
  function preenchido(c) {
    if (c.type === "checkbox") return c.checked !== c.defaultChecked; // "Excluir retratadas" vem marcado
    if (c.id === "kwop") return false; // só muda a combinação das palavras-chave
    if (c.id === "campo" || c.id === "n" || c.id === "ord") return c.value !== String(PADRAO[c.id]);
    return c.value.trim() !== "";
  }
  const GRUPOS = ["ac-termos", "ac-recorte", "ac-autoria", "ac-metricas"];
  const ativosDe = (grupo) => Array.from($(grupo).querySelectorAll("input, select")).filter(preenchido).length;
  // Em cada filtro preenchido, diz quais bases marcadas não o aplicam.
  const COM_ALCANCE = ["de", "ate", "idioma", "oa", "tipo", "area", "lic", "tit", "kw", "aut", "inst", "pub", "doi", "br", "orcid", "issn", "isbn", "fomento", "mincit", "rev"];
  function atualizarAlcance() {
    const fs = marcadas();
    for (const id of COM_ALCANCE) {
      const campo = $(id), caixa = campo && campo.closest(".grade-filtros > div, label.marcador");
      if (!caixa) continue;
      const alvo = caixa.matches("label") ? caixa.parentElement.classList.contains("marcadores") ? caixa : caixa.parentElement : caixa;
      let aviso = $("alcance-" + id);
      if (!aviso) {
        aviso = document.createElement("span");
        aviso.id = "alcance-" + id; aviso.className = "dica-fonte alcance";
        alvo.appendChild(aviso);
      }
      let sem = [], fora = id === "mincit" || id === "rev";
      if (preenchido(campo)) {
        const valor = campo.type === "checkbox" ? campo.checked : campo.value;
        sem = fs.filter((fonte) => {
          const base = normalizarParametros({ q: "teste", fontes: [fonte] });
          const comp = normalizarParametros({ q: "teste", fontes: [fonte], [id]: valor, ...(id === "kw" ? { kwop: $("kwop").value } : {}), ...(id === "lic" ? { oa: true } : {}) });
          if (fora) return !planejarFontes(comp).fontes.length;
          const ignorados = (p) => filtrosIgnorados({ ...p, fonte }).length;
          return ignorados(comp) > ignorados(id === "lic" ? { ...base, oa: true } : base);
        });
      }
      const nomes = sem.map((f) => NOMES_FONTE[f]);
      const quais = sem.length > 2 ? `${sem.length} das bases marcadas` : nomes.join(" e ");
      aviso.textContent = !sem.length ? "" : fora ? `Deixa de fora: ${quais}.` : `Sem efeito em: ${quais}.`;
      aviso.title = nomes.join(", ");
    }
  }
  const NO_RESUMO = [["q", "termo"], ["tit", "título contém"], ["kw", "palavras-chave"], ["excluir", "excluindo"], ["de", "a partir de"], ["ate", "até"], ["idioma", "idioma"], ["tipo", "tipo"], ["area", "área"], ["oa", "somente acesso aberto"], ["lic", "licença"], ["aut", "autor"], ["orcid", "ORCID"], ["inst", "instituição"], ["br", "com autor em instituição brasileira"], ["pub", "publicação"], ["issn", "ISSN"], ["isbn", "ISBN"], ["doi", "DOI"], ["fomento", "fomento"], ["mincit", "mínimo de citações"], ["rev", "somente revisadas por pares"], ["campo", "buscar em"], ["ord", "prioridade"], ["n", "máximo"]];
  function atualizarResumo() {
    const partes = [];
    for (const [id, rotulo] of NO_RESUMO) {
      const c = $(id);
      if (!c || (id === "q" ? !c.value.trim() : !preenchido(c))) continue;
      if (c.type === "checkbox") partes.push(rotulo);
      else {
        const v = c.tagName === "SELECT" ? c.options[c.selectedIndex].text : c.value.trim();
        partes.push(`${rotulo}: ${v}${id === "kw" && v.includes(",") ? ($("kwop").value === "OR" ? " (qualquer uma)" : " (todas)") : ""}`);
      }
    }
    if (!$("retr").checked) partes.push("incluindo obras retratadas");
    const bases = marcadas().map((f) => NOMES_FONTE[f]).join(", ");
    $("resumo-consulta").textContent = `Sua busca: ${partes.length ? partes.join("; ") : "sem termo nem filtros"}. Bases: ${bases}.`;
  }
  function atualizarContadores() {
    atualizarAlcance();
    atualizarResumo();
    if (ativosDe("identificadores")) $("identificadores").open = true;
    for (const g of GRUPOS) {
      const n = ativosDe(g), selo = $(g + "-n");
      selo.hidden = !n;
      selo.textContent = n === 1 ? "1 ativo" : `${n} ativos`;
    }
  }

  /* ---------- "Filtros avançados" ---------- */
  const painelFiltros = $("filtros");
  function mostrarFiltros(avancada) {
    painelFiltros.hidden = !avancada;
    $("aba-simples").setAttribute("aria-pressed", String(!avancada));
    $("aba-avancada").setAttribute("aria-pressed", String(avancada));
  }
  // #busca-avancada no endereço abre direto a subaba.
  function trocarModo(avancada) {
    mostrarFiltros(avancada);
    history.replaceState(null, "", location.pathname + location.search + (avancada ? "#busca-avancada" : ""));
  }
  $("aba-avancada").addEventListener("click", () => trocarModo(true));
  $("aba-simples").addEventListener("click", () => trocarModo(false));

  // Abre sozinho o painel quando há algum filtro ativo (por exemplo, vindo da URL).
  function abrirAtivos() {
    if (Array.from(painelFiltros.querySelectorAll("input, select")).some((c) => c.id !== "chave" && preenchido(c))) mostrarFiltros(true);
  }

  /* ---------- Perfis de bases ---------- */
  const PERFIS = {
    padrao: ["openalex", "crossref"],
    brasil: ["bdtd", "oasisbr", "openalex"],
    saude: ["europepmc", "openalex"],
    livros: ["openlibrary", "internetarchive"],
    aberto: ["openalex", "doaj", "hal"],
    limpar: ["openalex", "crossref"],
  };
  let oaDoPerfil = false; // "Somente acesso aberto" foi marcado pelo perfil, não pela pessoa
  function marcarAcessoAberto(marcado) {
    $("oa").checked = marcado;
    $("oa").dispatchEvent(new Event("change", { bubbles: true }));
  }
  // Resumo no cabeçalho do acordeão: "1 marcada: OpenAlex".
  function resumoBases() {
    const fs = marcadas();
    const nomes = fs.map((f) => NOMES_FONTE[f]);
    const lista = fs.length === todasFontes().length ? "todas" : nomes.length > 2 ? `${nomes.slice(0, 2).join(", ")} +${nomes.length - 2}` : nomes.join(", ");
    return `${fs.length} marcada${fs.length === 1 ? "" : "s"}: ${lista}`;
  }
  function aplicarFontes(lista) {
    const todas = todasFontes();
    todas.forEach((i) => { i.checked = lista.includes(i.value); });
    if (todas[0]) todas[0].dispatchEvent(new Event("change", { bubbles: true })); // o buscador.js atualiza avisos e filtros
    atualizarPerfis();
  }
  const todasMarcadas = () => todasFontes().every((i) => i.checked);
  $("marcar-todas").addEventListener("click", () => aplicarFontes(todasMarcadas() ? PADRAO.fontes : todasFontes().map((i) => i.value)));
  function atualizarPerfis() {
    $("marcar-todas").textContent = todasMarcadas() ? "Voltar ao padrão" : "Marcar todos";
    const atual = marcadas().slice().sort().join();
    const todas = todasFontes().map((i) => i.value).sort().join();
    document.querySelectorAll("[data-preset]").forEach((b) => {
      const alvo = b.dataset.preset === "todas" ? todas : (PERFIS[b.dataset.preset] || []).slice().sort().join();
      b.classList.toggle("ativo", b.dataset.preset !== "limpar" && alvo === atual && (b.dataset.preset !== "aberto" || $("oa").checked));
      b.setAttribute("aria-pressed", String(b.classList.contains("ativo")));
    });
    const n = $("ac-bases-n");
    if (n) { n.textContent = resumoBases(); n.title = marcadas().map((f) => NOMES_FONTE[f]).join(", "); }
  }
  document.querySelectorAll("[data-preset]").forEach((b) => b.addEventListener("click", () => {
    const k = b.dataset.preset;
    aplicarFontes(k === "todas" ? todasFontes().map((i) => i.value) : PERFIS[k]);
    if (k === "aberto") {
      if (!$("oa").checked) { oaDoPerfil = true; marcarAcessoAberto(true); }
    } else if (oaDoPerfil) {
      oaDoPerfil = false; marcarAcessoAberto(false);
    }
    atualizarPerfis();
  }));
  $("oa").addEventListener("change", (e) => { if (e.isTrusted) oaDoPerfil = false; atualizarPerfis(); });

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

  /* ---------- Limpar filtros ---------- */
  // Mantém o termo de busca, as bases marcadas e a chave de API.
  function limparFiltros() {
    for (const id of ["de", "ate", "tipo", "idioma", "area", "lic", "tit", "kw", "excluir", "aut", "orcid", "inst", "doi", "fomento", "mincit", "pub", "issn", "isbn"]) $(id).value = "";
    for (const id of ["campo", "ord", "n"]) $(id).value = String(PADRAO[id]);
    $("kwop").value = PADRAO.kwop;
    for (const id of ["oa", "br", "rev", "retr"]) $(id).checked = $(id).defaultChecked;
    oaDoPerfil = false;
    // Os eventos fazem o buscador.js atualizar avisos, selos, validações e links para outras bases.
    todasFontes()[0].dispatchEvent(new Event("change", { bubbles: true }));
    form.dispatchEvent(new Event("input", { bubbles: true }));
    atualizarPerfis();
    $("limpar-aviso").textContent = "Filtros limpos. Clique em Buscar para atualizar os resultados.";
  }
  $("limpar-filtros").addEventListener("click", limparFiltros);
  for (const tipo of ["input", "change"]) form.addEventListener(tipo, () => { atualizarContadores(); });
  form.addEventListener("submit", () => { $("limpar-aviso").textContent = ""; });
  // Ao iniciar a busca, recolhe o painel "Bases de dados" para os resultados ficarem à vista.
  form.addEventListener("submit", () => alternar($("ac-bases-b"), false));
  // Voltar/avançar do navegador: o buscador.js preenche o formulário antes; aqui só atualizamos os resumos.
  window.addEventListener("popstate", () => { abrirAtivos(); atualizarPerfis(); atualizarCompatibilidade(); atualizarContadores(); });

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
  atualizarContadores();
  abrirAtivos();
  if (location.hash === "#busca-avancada") mostrarFiltros(true);
  $("ate").placeholder = String(new Date().getFullYear());
});
