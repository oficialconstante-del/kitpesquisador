/* Construtor de string de busca booleana.
   Cada conceito reúne sinônimos (ligados por OR); os conceitos se ligam por AND; os termos a excluir, por NOT.
   Gera a consulta na sintaxe de Scopus, Web of Science, PubMed, SciELO, Google Acadêmico e uma versão genérica.
   A lógica é pura (testável em Node); a interface fica no final do arquivo. */
(function (raiz) {
  "use strict";

  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  const CAMPOS = {
    TAK: "Título, resumo e palavras-chave",
    TIAB: "Título e resumo",
    TI: "Somente o título",
    ALL: "Todos os campos / texto completo",
  };

  // Um termo por linha (ou separados por ponto e vírgula); sem repetidos e sem aspas soltas.
  function listaTermos(texto) {
    const vistos = new Set();
    const saida = [];
    String(texto == null ? "" : texto).split(/\r?\n|;/).forEach((bruto) => {
      let t = bruto.replace(/[“”„‟«»]/g, '"').replace(/\s+/g, " ").trim();
      if (!t) return;
      const entreAspas = /^".*"$/.test(t) && t.length > 2;
      t = t.replace(/"/g, "").trim();
      if (!t) return;
      const chave = t.toLowerCase();
      if (vistos.has(chave)) return;
      vistos.add(chave);
      saida.push({ texto: t, frase: entreAspas || /\s/.test(t) });
    });
    return saida;
  }

  // Termo pronto: frases entre aspas, palavras soltas sem aspas.
  const termo = (t) => (t.frase ? `"${t.texto}"` : t.texto);

  // (a OR "b c"): sem parênteses quando há um só termo.
  function grupo(termos, comTag) {
    const itens = termos.map((t) => termo(t) + (comTag || ""));
    return itens.length === 1 ? itens[0] : "(" + itens.join(" OR ") + ")";
  }

  const centro = (conceitos, tag) => conceitos.map((c) => grupo(c, tag)).join(" AND ");

  function intervalo(de, ate) {
    const d = parseInt(de, 10), a = parseInt(ate, 10);
    return { de: Number.isFinite(d) ? d : null, ate: Number.isFinite(a) ? a : null };
  }

  // opcoes: { conceitos: [texto], excluir: texto, campo: "TAK"|"TIAB"|"TI"|"ALL", de, ate, anoAtual }
  function construirBuscas(opcoes) {
    const o = opcoes || {};
    const conceitos = (o.conceitos || []).map(listaTermos).filter((c) => c.length);
    const excluir = listaTermos(o.excluir);
    const campo = CAMPOS[o.campo] ? o.campo : "TAK";
    const { de, ate } = intervalo(o.de, o.ate);
    const anoAtual = o.anoAtual || new Date().getFullYear();
    const avisos = [];
    if (!conceitos.length) return { vazio: true, buscas: [], avisos };

    [].concat(...conceitos, excluir).forEach((t) => {
      if (t.frase && /[*?]/.test(t.texto)) avisos.push(`"${t.texto}": o curinga (* ou ?) não funciona dentro de aspas na maioria das bases. Use só uma palavra com curinga, como "histor*".`);
    });

    const NOT = excluir.length ? grupo(excluir) : "";
    const buscas = [];

    // Genérica (EBSCO, ProQuest, BDTD, OpenAlex e a maioria dos catálogos)
    const gen = centro(conceitos) + (NOT ? ` NOT ${NOT}` : "");
    buscas.push({
      id: "generica", nome: "Genérica (AND, OR, NOT)", consulta: gen, url: "/?q=" + encodeURIComponent(gen), rotuloUrl: "Usar no buscador do site",
      nota: "Serve para EBSCO, ProQuest, BDTD, OpenAlex e a maioria dos catálogos. Escolha o campo (título, resumo) no formulário de cada base.",
    });

    // Scopus
    {
      const nucleo = centro(conceitos) + (NOT ? ` AND NOT ${NOT}` : "");
      const pref = { TAK: "TITLE-ABS-KEY", TIAB: "TITLE-ABS", TI: "TITLE", ALL: "ALL" }[campo];
      let q = `${pref}(${nucleo})`;
      if (de !== null) q += ` AND PUBYEAR > ${de - 1}`;
      if (ate !== null) q += ` AND PUBYEAR < ${ate + 1}`;
      buscas.push({ id: "scopus", nome: "Scopus", consulta: q, nota: "Cole em Advanced search (busca avançada). Exige acesso institucional (Portal de Periódicos da Capes, por exemplo)." });
    }

    // Web of Science
    {
      const nucleo = centro(conceitos) + (NOT ? ` NOT ${NOT}` : "");
      let q;
      if (campo === "TIAB") q = `(TI=(${nucleo}) OR AB=(${nucleo}))`;
      else q = `${{ TAK: "TS", TI: "TI", ALL: "ALL" }[campo]}=(${nucleo})`;
      if (de !== null || ate !== null) q += ` AND PY=(${de !== null ? de : 1900}-${ate !== null ? ate : anoAtual})`;
      buscas.push({ id: "wos", nome: "Web of Science", consulta: q, nota: "Cole na linha de busca avançada (Advanced Search). \"TS\" busca em título, resumo e palavras-chave. Exige acesso institucional." });
    }

    // PubMed
    {
      const tag = { TAK: "[tw]", TIAB: "[tiab]", TI: "[ti]", ALL: "" }[campo];
      let q = centro(conceitos, tag) + (excluir.length ? ` NOT ${excluir.length === 1 ? termo(excluir[0]) + tag : "(" + excluir.map((t) => termo(t) + tag).join(" OR ") + ")"}` : "");
      if (de !== null || ate !== null) q += ` AND (${de !== null ? de : 1800}:${ate !== null ? ate : 3000}[dp])`;
      buscas.push({ id: "pubmed", nome: "PubMed", consulta: q, url: "https://pubmed.ncbi.nlm.nih.gov/?term=" + encodeURIComponent(q), rotuloUrl: "Abrir no PubMed", nota: "\"[tw]\" busca em título, resumo, palavras-chave e termos MeSH. A sintaxe é a da busca padrão do PubMed." });
    }

    // SciELO
    {
      const nucleo = centro(conceitos);
      const X = nucleo;
      let q;
      if (campo === "TAK") q = `(ti:(${X}) OR ab:(${X}) OR kw:(${X}))`;
      else if (campo === "TIAB") q = `(ti:(${X}) OR ab:(${X}))`;
      else if (campo === "TI") q = `ti:(${X})`;
      else q = `(${X})`;
      if (NOT) q += ` AND NOT ${NOT}`;
      if (de !== null || ate !== null) q += ` AND year_cluster:[${de !== null ? de : "*"} TO ${ate !== null ? ate : "*"}]`;
      buscas.push({ id: "scielo", nome: "SciELO", consulta: q, url: "https://search.scielo.org/?lang=pt&q=" + encodeURIComponent(q), rotuloUrl: "Abrir no SciELO", nota: "Usa os campos ti (título), ab (resumo) e kw (palavras-chave) da busca do SciELO. Se algum campo não responder, use a busca avançada do site." });
    }

    // Google Acadêmico
    {
      const blocos = conceitos.map((c) => grupo(c)).join(" ");
      const excl = excluir.map((t) => "-" + (t.frase ? `"${t.texto}"` : t.texto)).join(" ");
      const q = blocos + (excl ? " " + excl : "");
      let url = "https://scholar.google.com/scholar?hl=pt-BR&q=" + encodeURIComponent(q);
      if (de !== null) url += "&as_ylo=" + de;
      if (ate !== null) url += "&as_yhi=" + ate;
      let nota = "Os conceitos se ligam por espaço (AND implícito) e a exclusão usa o sinal de menos.";
      if (campo !== "ALL") nota += " O Google Acadêmico não tem campos na própria busca; para limitar ao título use a busca avançada do site.";
      nota += " Ele nem sempre respeita parênteses: se os resultados vierem estranhos, pesquise um conceito de cada vez.";
      buscas.push({ id: "scholar", nome: "Google Acadêmico", consulta: q, url, rotuloUrl: "Abrir no Google Acadêmico", nota });
    }

    return { vazio: false, buscas, avisos };
  }

  const EXEMPLO = {
    conceitos: ["historiografia\nhistória da historiografia\nteoria da história", "Brasil\nImpério do Brasil\nséculo XIX"],
    excluir: "",
  };

  const api = { CAMPOS, listaTermos, construirBuscas, EXEMPLO };
  if (typeof module !== "undefined" && module.exports) module.exports = api;

  /* ---------- interface ---------- */
  if (typeof document === "undefined") return;
  document.addEventListener("DOMContentLoaded", () => {
    const $ = (id) => document.getElementById(id);
    if (!$("b-conceitos")) return;
    const MAX = 6;
    const caixa = $("b-conceitos");

    function conceitoHtml(n, valor) {
      return `<div class="conceito" data-conceito>
        <div class="conceito-topo"><label for="b-c${n}">Conceito ${n}</label>
        <button type="button" class="botao botao-secundario botao-pequeno" data-remover aria-label="Remover o conceito ${n}">Remover</button></div>
        <textarea id="b-c${n}" rows="4" placeholder="Um termo por linha (sinônimos)">${esc(valor || "")}</textarea></div>`;
    }
    function renumerar() {
      caixa.querySelectorAll("[data-conceito]").forEach((c, i) => {
        c.querySelector("label").textContent = "Conceito " + (i + 1);
        c.querySelector("label").setAttribute("for", "b-c" + (i + 1));
        c.querySelector("textarea").id = "b-c" + (i + 1);
        c.querySelector("[data-remover]").setAttribute("aria-label", "Remover o conceito " + (i + 1));
        c.querySelector("[data-remover]").hidden = caixa.children.length <= 1;
      });
      $("b-adicionar").disabled = caixa.children.length >= MAX;
    }
    function adicionar(valor) {
      if (caixa.children.length >= MAX) return;
      const d = document.createElement("div");
      d.innerHTML = conceitoHtml(caixa.children.length + 1, valor);
      caixa.appendChild(d.firstElementChild);
      renumerar();
    }

    function desenhar() {
      const conceitos = Array.from(caixa.querySelectorAll("textarea")).map((t) => t.value);
      const r = construirBuscas({ conceitos, excluir: $("b-excluir").value, campo: $("b-campo").value, de: $("b-de").value, ate: $("b-ate").value });
      const saida = $("b-saida");
      saida.innerHTML = "";
      $("b-vazio").hidden = !r.vazio;
      const av = $("b-avisos");
      av.innerHTML = r.avisos.map((a) => `<li>${esc(a)}</li>`).join("");
      av.hidden = !r.avisos.length;
      r.buscas.forEach((b) => {
        const art = document.createElement("article");
        art.className = "cartao busca-card";
        art.innerHTML = `<h3>${esc(b.nome)}</h3>
          <pre class="busca-codigo" tabindex="0">${esc(b.consulta)}</pre>
          <p class="fi-dica">${esc(b.nota)}</p>
          <div class="linha-controles">
            <button type="button" class="botao botao-pequeno" data-copiar="${esc(b.id)}" data-goatcounter-click="busca-copiar-${esc(b.id)}">Copiar</button>
            ${b.url ? `<a class="botao botao-secundario botao-pequeno" href="${esc(b.url)}" ${b.url.startsWith("/") ? "" : 'target="_blank" rel="noopener noreferrer"'}>${esc(b.rotuloUrl)}</a>` : ""}
            <span class="ref-status" role="status" aria-live="polite"></span>
          </div>`;
        art.querySelector("[data-copiar]").addEventListener("click", async (e) => {
          const st = art.querySelector(".ref-status");
          try { await navigator.clipboard.writeText(b.consulta); st.textContent = "Copiado."; } catch (er) { st.textContent = "Selecione o texto e copie com Ctrl+C."; }
          if (window.kpEvento) window.kpEvento("busca-copiar-" + b.id);
        });
        saida.appendChild(art);
      });
    }

    caixa.addEventListener("input", desenhar);
    caixa.addEventListener("click", (e) => {
      const b = e.target.closest("[data-remover]");
      if (!b || caixa.children.length <= 1) return;
      b.closest("[data-conceito]").remove();
      renumerar(); desenhar();
    });
    ["b-excluir", "b-campo", "b-de", "b-ate"].forEach((id) => { $(id).addEventListener("input", desenhar); $(id).addEventListener("change", desenhar); });
    $("b-adicionar").addEventListener("click", () => { adicionar(""); desenhar(); });
    $("b-exemplo").addEventListener("click", () => {
      caixa.innerHTML = "";
      EXEMPLO.conceitos.forEach((c) => adicionar(c));
      $("b-excluir").value = EXEMPLO.excluir;
      desenhar();
    });
    $("b-limpar").addEventListener("click", () => {
      caixa.innerHTML = "";
      adicionar(""); adicionar("");
      $("b-excluir").value = ""; $("b-de").value = ""; $("b-ate").value = "";
      desenhar();
    });

    adicionar(""); adicionar("");
    desenhar();
  });
})(typeof window !== "undefined" ? window : globalThis);
