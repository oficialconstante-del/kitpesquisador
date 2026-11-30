/* Conversor de referências: lê BibTeX, RIS ou EndNote (.enw), formata em ABNT, APA, MLA ou Chicago
   e converte entre BibTeX, EndNote, Reference Manager (RIS) e RefWorks.
   Reaproveita a formatação e a exportação de referencias.js. A lógica é pura (testável em Node);
   a interface fica no final do arquivo. */
(function (raiz) {
  "use strict";

  const R = typeof module !== "undefined" && module.exports ? require("./referencias.js") : raiz;

  const linha = (s) => String(s == null ? "" : s).replace(/\s+/g, " ").trim();
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  /* ======================= utilidades ======================= */

  const COMBINANTES = { "'": "́", "`": "̀", "^": "̂", '"': "̈", "~": "̃", "=": "̄", ".": "̇" };

  // Remove comandos do LaTeX: \'{e} → é, \c{c} → ç, \& → &, chaves e \textit{...}.
  function deLatex(s) {
    s = String(s == null ? "" : s);
    s = s.replace(/\\i(?![a-zA-Z])/g, "i").replace(/\\j(?![a-zA-Z])/g, "j");
    s = s.replace(/\\(['`^"~=.])\s*\{?\s*([a-zA-Z])\s*\}?/g, (m, acento, letra) => (letra + COMBINANTES[acento]).normalize("NFC"));
    s = s.replace(/\\c\s*\{?\s*([a-zA-Z])\s*\}?/g, (m, letra) => (letra + "̧").normalize("NFC"));
    s = s.replace(/\\([&%_$#{}])/g, "$1");
    s = s.replace(/---/g, "—").replace(/--/g, "–");
    s = s.replace(/\\(?:textit|textbf|emph|textsc|textrm|url|href)\b/g, "");
    s = s.replace(/\\[a-zA-Z]+\s*/g, "");
    s = s.replace(/[{}]/g, "");
    return linha(s);
  }

  // "Título: subtítulo" → ["Título", "subtítulo"]
  function dividirTitulo(t) {
    t = linha(t);
    const i = t.indexOf(": ");
    if (i > 0 && i < t.length - 2) return [t.slice(0, i), t.slice(i + 2)];
    return [t, ""];
  }

  const MESES_TXT = { jan: 1, fev: 2, feb: 2, mar: 3, abr: 4, apr: 4, mai: 5, may: 5, jun: 6, jul: 7, ago: 8, aug: 8, set: 9, sep: 9, out: 10, oct: 10, nov: 11, dez: 12, dec: 12 };
  function mesDeTexto(s) {
    const t = String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
    if (/^\d{1,2}$/.test(t) && +t >= 1 && +t <= 12) return +t;
    const m = /[a-z]{3}/.exec(t);
    return m && MESES_TXT[m[0]] ? MESES_TXT[m[0]] : 0;
  }

  const anoDe = (s) => { const m = /\b(\d{4})\b/.exec(String(s || "")); return m ? m[1] : ""; };
  const paginasDe = (s) => linha(s).replace(/\s*[-–—]+\s*/g, "-");
  const doiDe = (s) => R.normalizarDoi(linha(s));

  function dataIsoDe(s) {
    s = linha(s);
    let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(s);
    if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
    return "";
  }

  function novaRef(tipo) {
    return {
      tipo, autores: "", inst: false, org: false, titulo: "", subtitulo: "", periodico: "", volume: "", numero: "", paginas: "",
      obra: "", organizadores: "", edicao: "", local: "", editora: "", site: "", tese: "Tese|Doutorado", curso: "", instituicao: "",
      ano: "", mes: "", dia: "", doi: "", url: "", acesso: "",
    };
  }

  function grauDe(texto) {
    const t = String(texto || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    if (/doutor|phd|ph\.d|doctoral/.test(t)) return "Tese|Doutorado";
    if (/mestr|master|msc|\bma\b|dissert/.test(t)) return "Dissertação|Mestrado";
    if (/gradua|bachelor|tcc|conclus|\bba\b|monografia de gradua/.test(t)) return "Trabalho de conclusão de curso|Graduação";
    if (/especializa|monograf/.test(t)) return "Monografia|Especialização";
    return "";
  }
  const cursoDe = (texto) => { const m = /\bem\s+([^)]+?)\)?\s*$/i.exec(String(texto || "")); return m ? linha(m[1]) : ""; };

  // Junta autores (lista de { texto, inst }) no formato do gerador.
  function juntarAutores(lista, avisos) {
    const itens = lista.filter((a) => a && a.texto);
    if (!itens.length) return { autores: "", inst: false };
    const todosInst = itens.every((a) => a.inst);
    if (!todosInst && itens.some((a) => a.inst)) avisos.push("Autoria mista (pessoas e instituição): confira os nomes.");
    return { autores: itens.map((a) => a.texto).join("\n"), inst: todosInst };
  }

  /* ======================= BibTeX ======================= */

  // Índice logo após o bloco balanceado que abre em texto[ini] ("{" ou "(").
  function fimBloco(texto, ini) {
    if (texto[ini] === "(") { const f = texto.indexOf(")", ini); return f < 0 ? texto.length : f + 1; }
    let d = 0;
    for (let i = ini; i < texto.length; i++) {
      const c = texto[i];
      if (c === "\\") { i++; continue; }
      if (c === "{") d++;
      else if (c === "}") { d--; if (d === 0) return i + 1; }
    }
    return texto.length;
  }

  function lerBibtex(texto) {
    const entradas = [];
    let i = 0;
    const n = texto.length;
    while (i < n) {
      const a = texto.indexOf("@", i);
      if (a < 0) break;
      const m = /^@\s*([A-Za-z]+)\s*([{(])/.exec(texto.slice(a, a + 80));
      if (!m) { i = a + 1; continue; }
      const tipo = m[1].toLowerCase();
      const ini = a + m[0].length - 1;
      if (tipo === "comment" || tipo === "string" || tipo === "preamble") { i = fimBloco(texto, ini); continue; }
      const fecha = m[2] === "{" ? "}" : ")";
      let j = ini + 1;
      // chave
      let fimChave = j;
      while (fimChave < n && texto[fimChave] !== "," && texto[fimChave] !== fecha) fimChave++;
      const chave = texto.slice(j, fimChave).trim();
      j = fimChave;
      const campos = {};
      while (j < n) {
        while (j < n && /[\s,]/.test(texto[j])) j++;
        if (j >= n || texto[j] === fecha) { j++; break; }
        const nm = /^[A-Za-z0-9_\-:]+/.exec(texto.slice(j, j + 60));
        if (!nm) { j++; continue; }
        const nome = nm[0].toLowerCase();
        j += nm[0].length;
        while (j < n && /\s/.test(texto[j])) j++;
        if (texto[j] !== "=") continue;
        j++;
        let valor = "";
        for (;;) {
          while (j < n && /\s/.test(texto[j])) j++;
          if (texto[j] === "{") {
            const f = fimBloco(texto, j);
            valor += texto.slice(j + 1, f - 1);
            j = f;
          } else if (texto[j] === '"') {
            let k = j + 1, d = 0;
            while (k < n) {
              const c = texto[k];
              if (c === "\\") { k += 2; continue; }
              if (c === "{") d++;
              else if (c === "}") d--;
              else if (c === '"' && d === 0) break;
              k++;
            }
            valor += texto.slice(j + 1, k);
            j = k + 1;
          } else {
            const b = /^[^,\s}#)]+/.exec(texto.slice(j, j + 80));
            if (b) { valor += b[0]; j += b[0].length; } else break;
          }
          while (j < n && /\s/.test(texto[j])) j++;
          if (texto[j] === "#") { j++; continue; }
          break;
        }
        if (!(nome in campos)) campos[nome] = valor;
      }
      entradas.push({ tipo, chave, campos });
      i = j;
    }
    return entradas;
  }

  // Divide "A and B and {C D}" respeitando chaves.
  function dividirAnd(s) {
    const partes = [];
    let d = 0, atual = "";
    const palavras = String(s || "").split(/(\s+)/);
    for (const p of palavras) {
      if (d === 0 && /^and$/i.test(p)) { partes.push(atual.trim()); atual = ""; continue; }
      for (const c of p) { if (c === "{") d++; else if (c === "}") d--; }
      atual += p;
    }
    if (atual.trim()) partes.push(atual.trim());
    return partes.filter(Boolean);
  }

  function autorBib(token) {
    const t = token.trim();
    // {Ministério da Saúde} (chaves externas e sem vírgula): instituição
    if (/^\{[^{}]*\}$/.test(t) && !t.includes(",")) return { texto: deLatex(t), inst: true };
    const partes = [];
    let d = 0, atual = "";
    for (const c of t) {
      if (c === "{") d++;
      if (c === "}") d--;
      if (c === "," && d === 0) { partes.push(atual); atual = ""; } else atual += c;
    }
    partes.push(atual);
    const limpa = partes.map(deLatex).filter(Boolean);
    if (limpa.length >= 2) return { texto: `${limpa[0]}, ${limpa.slice(1).join(" ")}`, inst: false };
    return { texto: limpa[0] || "", inst: false };
  }

  function refDeBibtex(e) {
    const f = e.campos;
    const avisos = [];
    const g = (...nomes) => { for (const n of nomes) if (f[n] != null && linha(f[n])) return deLatex(f[n]); return ""; };
    let tipo = "livro";
    let grau = "";
    const t = e.tipo;
    if (t === "article") tipo = "artigo";
    else if (t === "book" || t === "booklet") tipo = "livro";
    else if (t === "inbook" || t === "incollection") tipo = "capitulo";
    else if (t === "inproceedings" || t === "conference") { tipo = "capitulo"; avisos.push("Trabalho em evento tratado como capítulo de livro: confira."); }
    else if (t === "phdthesis") { tipo = "tese"; grau = "Tese|Doutorado"; }
    else if (t === "mastersthesis") { tipo = "tese"; grau = "Dissertação|Mestrado"; }
    else if (t === "thesis") { tipo = "tese"; grau = grauDe(g("type")); if (!grau) { grau = "Dissertação|Mestrado"; avisos.push("Grau do trabalho acadêmico não informado: assumido mestrado."); } }
    else if (t === "online" || t === "electronic" || t === "www" || t === "webpage") tipo = "site";
    else if (t === "misc" || t === "unpublished") { tipo = f.url || f.howpublished ? "site" : "livro"; avisos.push("Tipo @" + t + " convertido por aproximação."); }
    else { tipo = "livro"; avisos.push("Tipo @" + t + " convertido como livro: confira."); }

    const r = novaRef(tipo);
    const autores = dividirAnd(f.author).map(autorBib);
    const editores = dividirAnd(f.editor).map(autorBib);
    let ja = juntarAutores(autores, avisos);
    if (!ja.autores && editores.length && (tipo === "livro")) { ja = juntarAutores(editores, avisos); r.org = true; }
    r.autores = ja.autores; r.inst = ja.inst;
    if (tipo === "capitulo" && editores.length) r.organizadores = editores.map((a) => a.texto).join("\n");

    const [tit, sub] = dividirTitulo(g("title"));
    r.titulo = tit; r.subtitulo = sub;
    r.ano = anoDe(g("year") || g("date"));
    const mes = mesDeTexto(g("month")) || (/^\d{4}-(\d{2})/.test(g("date")) ? +/^\d{4}-(\d{2})/.exec(g("date"))[1] : 0);
    if (mes && (tipo === "artigo" || tipo === "site")) r.mes = String(mes);
    r.doi = doiDe(g("doi"));
    r.url = g("url");
    r.acesso = dataIsoDe(g("urldate"));
    r.local = g("address", "location");
    r.edicao = g("edition");
    if (tipo === "artigo") { r.periodico = g("journal", "journaltitle", "journal-title"); r.volume = g("volume"); r.numero = g("number", "issue"); r.paginas = paginasDe(g("pages")); }
    if (tipo === "capitulo") { r.obra = g("booktitle", "maintitle"); r.paginas = paginasDe(g("pages")); r.editora = g("publisher", "organization"); }
    if (tipo === "livro") r.editora = g("publisher", "organization", "institution");
    if (tipo === "site") r.site = g("howpublished", "organization", "publisher", "journal");
    if (tipo === "tese") {
      r.tese = grau; r.instituicao = g("school", "institution", "publisher");
      r.curso = cursoDe(g("type"));
    }
    return { ref: r, avisos };
  }

  /* ======================= RIS ======================= */

  function lerRis(texto) {
    const entradas = [];
    let atual = null;
    for (const bruta of String(texto).split(/\r?\n/)) {
      const m = /^([A-Z][A-Z0-9])\s{1,2}-\s?(.*)$/.exec(bruta);
      if (!m) {
        if (atual && atual.ultimo && bruta.trim() && !/^[A-Z][A-Z0-9]\s/.test(bruta)) atual.campos[atual.ultimo][atual.campos[atual.ultimo].length - 1] += " " + bruta.trim();
        continue;
      }
      const [, tag, valor] = m;
      if (tag === "TY") { atual = { tipo: valor.trim(), campos: {}, ultimo: "" }; entradas.push(atual); continue; }
      if (tag === "ER") { atual = null; continue; }
      if (!atual) continue;
      (atual.campos[tag] = atual.campos[tag] || []).push(valor.trim());
      atual.ultimo = tag;
    }
    return entradas;
  }

  function refDeRis(e) {
    const f = e.campos;
    const avisos = [];
    const g = (...tags) => { for (const t of tags) if (f[t] && linha(f[t][0])) return linha(f[t][0]); return ""; };
    const todos = (...tags) => { for (const t of tags) if (f[t] && f[t].length) return f[t].map(linha).filter(Boolean); return []; };
    const T = e.tipo.toUpperCase();
    let tipo = "livro";
    if (/^(JOUR|JFULL|MGZN|NEWS|EJOUR)$/.test(T)) tipo = "artigo";
    else if (/^(BOOK|EBOOK|EDBOOK)$/.test(T)) tipo = "livro";
    else if (/^(CHAP|ECHAP)$/.test(T)) tipo = "capitulo";
    else if (/^(CPAPER|CONF)$/.test(T)) { tipo = "capitulo"; avisos.push("Trabalho em evento tratado como capítulo de livro: confira."); }
    else if (T === "THES") tipo = "tese";
    else if (/^(ELEC|WEB|BLOG|ICOMM)$/.test(T)) tipo = "site";
    else { tipo = "livro"; avisos.push("Tipo RIS " + T + " convertido como livro: confira."); }

    const r = novaRef(tipo);
    const autores = todos("AU", "A1").map((l) => ({ texto: deLatex(l), inst: false }));
    const editores = todos("ED", "A2", "A3").map(deLatex);
    let ja = juntarAutores(autores, avisos);
    if (!ja.autores && editores.length && tipo === "livro") { ja = { autores: editores.join("\n"), inst: false }; r.org = true; }
    r.autores = ja.autores; r.inst = ja.inst;
    if (tipo === "capitulo") r.organizadores = editores.join("\n");

    const [tit, sub] = dividirTitulo(deLatex(g("TI", "T1")));
    r.titulo = tit; r.subtitulo = sub;
    r.ano = anoDe(g("PY", "Y1", "DA"));
    const da = g("DA").split("/");
    const mes = da.length > 1 ? +da[1] : 0;
    if (mes >= 1 && mes <= 12 && (tipo === "artigo" || tipo === "site")) r.mes = String(mes);
    if (tipo === "site" && mes && da[2] && +da[2]) r.dia = String(+da[2]);
    r.doi = doiDe(g("DO"));
    r.url = g("UR", "L1");
    const y2 = /^(\d{4})\/(\d{1,2})\/(\d{1,2})/.exec(g("Y2"));
    if (y2) r.acesso = `${y2[1]}-${y2[2].padStart(2, "0")}-${y2[3].padStart(2, "0")}`;
    r.local = deLatex(g("CY"));
    r.edicao = deLatex(g("ET"));
    const sp = g("SP"), ep = g("EP");
    const pg = sp ? (ep && ep !== sp ? `${sp}-${ep}` : sp) : "";
    if (tipo === "artigo") { r.periodico = deLatex(g("JO", "JF", "T2", "JA", "J2")); r.volume = deLatex(g("VL")); r.numero = deLatex(g("IS")); r.paginas = pg; }
    if (tipo === "capitulo") { r.obra = deLatex(g("T2", "BT", "JO")); r.paginas = pg; r.editora = deLatex(g("PB")); }
    if (tipo === "livro") r.editora = deLatex(g("PB"));
    if (tipo === "site") r.site = deLatex(g("T2", "PB"));
    if (tipo === "tese") {
      r.instituicao = deLatex(g("PB"));
      const m3 = g("M3", "N1");
      r.tese = grauDe(m3) || "Dissertação|Mestrado";
      if (!grauDe(m3)) avisos.push("Grau do trabalho acadêmico não informado: assumido mestrado.");
      r.curso = cursoDe(m3);
    }
    return { ref: r, avisos };
  }

  /* ======================= EndNote (.enw) ======================= */

  function lerEndnote(texto) {
    const entradas = [];
    let atual = null;
    for (const bruta of String(texto).split(/\r?\n/)) {
      const m = /^%(\S)\s?(.*)$/.exec(bruta);
      if (!m) continue;
      const [, tag, valor] = m;
      if (tag === "0") { atual = { tipo: valor.trim(), campos: {} }; entradas.push(atual); continue; }
      if (!atual) continue;
      (atual.campos[tag] = atual.campos[tag] || []).push(valor.trim());
    }
    return entradas;
  }

  function refDeEndnote(e) {
    const f = e.campos;
    const avisos = [];
    const g = (...tags) => { for (const t of tags) if (f[t] && linha(f[t][0])) return linha(f[t][0]); return ""; };
    const todos = (t) => (f[t] || []).map(linha).filter(Boolean);
    const T = e.tipo.toLowerCase();
    let tipo = "livro";
    if (/journal article|magazine article|newspaper article/.test(T)) tipo = "artigo";
    else if (/^book$|edited book|^book,? whole/.test(T)) tipo = "livro";
    else if (/book section|chapter/.test(T)) tipo = "capitulo";
    else if (/conference/.test(T)) { tipo = "capitulo"; avisos.push("Trabalho em evento tratado como capítulo de livro: confira."); }
    else if (/thesis|dissertation/.test(T)) tipo = "tese";
    else if (/web page|electronic|online/.test(T)) tipo = "site";
    else { tipo = "livro"; avisos.push("Tipo EndNote \"" + e.tipo + "\" convertido como livro: confira."); }

    const r = novaRef(tipo);
    const autores = todos("A").map((l) => ({ texto: deLatex(l), inst: false }));
    const editores = todos("E").map(deLatex);
    let ja = juntarAutores(autores, avisos);
    if (!ja.autores && editores.length && tipo === "livro") { ja = { autores: editores.join("\n"), inst: false }; r.org = true; }
    r.autores = ja.autores; r.inst = ja.inst;
    if (tipo === "capitulo") r.organizadores = editores.join("\n");
    const [tit, sub] = dividirTitulo(deLatex(g("T")));
    r.titulo = tit; r.subtitulo = sub;
    r.ano = anoDe(g("D"));
    const mes = mesDeTexto(g("8"));
    if (mes && (tipo === "artigo" || tipo === "site")) r.mes = String(mes);
    const dia = /^(\d{1,2})\s/.exec(g("8"));
    if (tipo === "site" && dia) r.dia = dia[1];
    r.doi = doiDe(g("R"));
    r.url = g("U");
    r.local = deLatex(g("C"));
    r.edicao = deLatex(g("7"));
    if (tipo === "artigo") { r.periodico = deLatex(g("J", "B")); r.volume = deLatex(g("V")); r.numero = deLatex(g("N")); r.paginas = paginasDe(g("P")); }
    if (tipo === "capitulo") { r.obra = deLatex(g("B")); r.paginas = paginasDe(g("P")); r.editora = deLatex(g("I")); }
    if (tipo === "livro") r.editora = deLatex(g("I"));
    if (tipo === "site") r.site = deLatex(g("B", "I"));
    if (tipo === "tese") {
      r.instituicao = deLatex(g("I"));
      const t9 = g("9");
      r.tese = grauDe(t9) || "Dissertação|Mestrado";
      if (!grauDe(t9)) avisos.push("Grau do trabalho acadêmico não informado: assumido mestrado.");
      r.curso = cursoDe(t9);
    }
    return { ref: r, avisos };
  }

  /* ======================= leitura geral ======================= */

  function detectar(texto) {
    const t = String(texto || "");
    if (/^\s*@\s*[A-Za-z]+\s*[{(]/m.test(t)) return "bibtex";
    if (/^TY\s{1,2}-/m.test(t)) return "ris";
    if (/^%0\s/m.test(t)) return "endnote";
    return null;
  }

  // Formatos de saída (as funções vêm de referencias.js).
  const EXPORTACOES = {
    bibtex: { ext: "bib", mime: "application/x-bibtex", fn: (refs) => R.bibtex(refs) },
    endnote: { ext: "enw", mime: "application/x-endnote-refer", fn: (refs) => R.endnote(refs) },
    refman: { ext: "ris", mime: "application/x-research-info-systems", fn: (refs) => R.ris(refs) },
    refworks: { ext: "txt", mime: "text/plain", fn: (refs) => R.refworks(refs) },
  };

  const NOMES_FORMATO = { bibtex: "BibTeX", ris: "RIS (Reference Manager)", endnote: "EndNote (.enw)" };

  // RIS e EndNote não distinguem pessoa de instituição: uma só palavra em maiúsculas ("IBGE") é instituição;
  // nome longo sem vírgula fica como pessoa, com aviso.
  function inferirInstituicao(x) {
    const r = x.ref;
    if (r.inst || !r.autores) return;
    const linhas = r.autores.split("\n").filter(Boolean);
    if (linhas.length && linhas.every((l) => !l.includes(",") && !/\s/.test(l) && l === l.toUpperCase() && l !== l.toLowerCase())) { r.inst = true; return; }
    const suspeita = linhas.find((l) => !l.includes(",") && l.split(/\s+/).length >= 3);
    if (suspeita) x.avisos.push(`Confira se "${suspeita}" é uma pessoa ou uma instituição (marque como instituição no gerador, se for).`);
  }

  // Devolve { formato, itens: [{ ref, avisos }], ignorados }.
  function lerReferencias(texto) {
    const formato = detectar(texto);
    if (!formato) return { formato: null, itens: [], ignorados: 0 };
    let brutos;
    if (formato === "bibtex") brutos = lerBibtex(texto).map(refDeBibtex);
    else if (formato === "ris") brutos = lerRis(texto).map(refDeRis);
    else brutos = lerEndnote(texto).map(refDeEndnote);
    if (formato !== "bibtex") brutos.forEach((x) => inferirInstituicao(x));
    const itens = brutos.filter((x) => linha(x.ref.titulo));
    return { formato, itens, ignorados: brutos.length - itens.length };
  }

  // Ordem alfabética (como a lista do gerador de referências).
  function ordenar(itens) {
    const chave = (x) => R.formatar(x.ref, "abnt").texto;
    return itens.map((x) => ({ x, k: chave(x) })).sort((a, b) => a.k.localeCompare(b.k, "pt-BR", { sensitivity: "base" })).map((p) => p.x);
  }

  const api = { deLatex, dividirTitulo, mesDeTexto, detectar, lerBibtex, lerRis, lerEndnote, lerReferencias, ordenar, refDeBibtex, refDeRis, refDeEndnote, NOMES_FORMATO, EXPORTACOES };
  if (typeof module !== "undefined" && module.exports) module.exports = api;

  /* ---------- interface ---------- */
  if (typeof document === "undefined") return;
  document.addEventListener("DOMContentLoaded", () => {
    const $ = (id) => document.getElementById(id);
    if (!$("v-entrada")) return;
    let resultado = { formato: null, itens: [], ignorados: 0 };

    function estiloAtual() { return $("v-estilo").value; }

    function desenhar() {
      const itens = ordenar(resultado.itens);
      const lista = $("v-lista");
      lista.innerHTML = "";
      const tem = itens.length > 0;
      $("v-saida").hidden = !tem;
      const texto = $("v-entrada").value.trim();
      const st = $("v-estado");
      if (!texto) { st.hidden = true; return; }
      st.hidden = false;
      if (!resultado.formato) {
        st.className = "mensagem erro";
        st.textContent = "Não reconheci o formato. Cole um arquivo BibTeX (@article{…}), RIS (começa com TY  - ) ou EndNote (%0 …).";
        return;
      }
      st.className = "mensagem " + (tem ? "ok" : "alerta");
      st.textContent = `Formato reconhecido: ${NOMES_FORMATO[resultado.formato]}. ${itens.length} referência${itens.length === 1 ? "" : "s"} lida${itens.length === 1 ? "" : "s"}` +
        (resultado.ignorados ? `; ${resultado.ignorados} sem título foram ignorada${resultado.ignorados === 1 ? "" : "s"}.` : ".");
      itens.forEach((x) => {
        const f = R.formatar(x.ref, estiloAtual());
        const falta = R.pendencias(x.ref);
        const notas = x.avisos.concat(falta.length ? ["Faltam: " + falta.join(", ") + "."] : []);
        const li = document.createElement("li");
        li.innerHTML = `<span class="ref-texto">${f.html}</span>` + (notas.length ? `<span class="ref-notas">${notas.map((n) => `<span class="selo selo-aviso">${esc(n)}</span>`).join(" ")}</span>` : "");
        lista.appendChild(li);
      });
    }

    function converter() {
      resultado = lerReferencias($("v-entrada").value);
      desenhar();
    }

    let tempo;
    $("v-entrada").addEventListener("input", () => { clearTimeout(tempo); tempo = setTimeout(converter, 250); });
    $("v-estilo").addEventListener("change", desenhar);
    $("v-lingua").addEventListener("change", () => { R.definirLingua($("v-lingua").value); desenhar(); });

    $("v-arquivo").addEventListener("change", (e) => {
      const arq = e.target.files && e.target.files[0];
      if (!arq) return;
      if (arq.size > 5 * 1024 * 1024) { $("v-estado").hidden = false; $("v-estado").className = "mensagem erro"; $("v-estado").textContent = "Arquivo grande demais (limite de 5 MB)."; return; }
      const leitor = new FileReader();
      leitor.onload = () => { $("v-entrada").value = String(leitor.result || ""); converter(); };
      leitor.readAsText(arq);
      e.target.value = "";
    });

    $("v-copiar").addEventListener("click", async () => {
      const itens = ordenar(resultado.itens);
      const fmt = itens.map((x) => R.formatar(x.ref, estiloAtual()));
      const html = fmt.map((f) => `<p>${f.html}</p>`).join("");
      const texto = fmt.map((f) => f.texto).join("\n\n");
      try {
        if (navigator.clipboard && window.ClipboardItem) await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([texto], { type: "text/plain" }) })]);
        else await navigator.clipboard.writeText(texto);
        $("v-status").textContent = "Lista copiada.";
      } catch (e) { $("v-status").textContent = "Não foi possível copiar. Selecione a lista e copie com Ctrl+C."; }
      if (window.kpEvento) window.kpEvento("conv-copiar");
    });

    document.querySelectorAll("[data-exportar]").forEach((b) => {
      b.addEventListener("click", () => {
        const ex = EXPORTACOES[b.dataset.exportar];
        const refs = ordenar(resultado.itens).map((x) => x.ref);
        if (!ex || !refs.length) return;
        const blob = new Blob([ex.fn(refs)], { type: ex.mime + ";charset=utf-8" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `referencias.${ex.ext}`;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        if (window.kpEvento) window.kpEvento("conv-baixar-" + b.dataset.exportar);
      });
    });

    $("v-enviar").addEventListener("click", () => {
      const refs = resultado.itens.map((x) => x.ref);
      if (!refs.length) return;
      try {
        let atual = [];
        try { atual = JSON.parse(localStorage.getItem("kp_refs") || "[]"); if (!Array.isArray(atual)) atual = []; } catch (e) { atual = []; }
        const chave = (r) => (r.titulo + "|" + r.ano + "|" + r.autores).toLowerCase();
        const existentes = new Set(atual.map(chave));
        const novas = refs.filter((r) => !existentes.has(chave(r)));
        localStorage.setItem("kp_refs", JSON.stringify(atual.concat(novas)));
        $("v-status").innerHTML = `${novas.length} referência${novas.length === 1 ? "" : "s"} adicionada${novas.length === 1 ? "" : "s"} à sua lista (${refs.length - novas.length} já estava${refs.length - novas.length === 1 ? "" : "m"} lá). <a href="/ferramentas/gerador-de-referencias/">Abrir o gerador de referências</a>`;
      } catch (e) { $("v-status").textContent = "Não foi possível salvar neste navegador."; }
    });

    $("v-limpar").addEventListener("click", () => { $("v-entrada").value = ""; $("v-status").textContent = ""; converter(); });

    try { const l = localStorage.getItem("kp_ref_lingua"); if (l) { $("v-lingua").value = l; R.definirLingua(l); } } catch (e) { /* ok */ }
    converter();
  });
})(typeof window !== "undefined" ? window : globalThis);
