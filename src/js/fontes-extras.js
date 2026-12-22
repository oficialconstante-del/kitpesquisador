/* Fontes adicionais do buscador do Kit Pesquisador: BDTD, DOAJ, HAL, OpenAIRE, Europe PMC
   (que inclui o PubMed), DataCite e Zenodo. Todas são consultadas direto do navegador do visitante.
   Cada fonte tem: montagem da URL, extração da resposta e normalização para o formato comum de resultado.
   Fica num arquivo próprio, dentro de uma função, para não colidir com nomes do buscador.js. */
(function (raiz) {
  "use strict";

  const POR_PAGINA = 25;
  const enc = encodeURIComponent;

  /* ---------- utilidades ---------- */

  const seguro = (u) => (typeof u === "string" && /^https?:\/\//i.test(u.trim()) ? u.trim() : "");
  // Link direto para um arquivo PDF (ou para o download de um PDF em portais OJS/DSpace); "" se não parecer um.
  const ehPdf = (u) => /\.pdf(?:[/?#]|$)/i.test(u) || /\/(?:article\/download|bitstream|bitstreams|viewFile)\//i.test(u);
  const pdfDe = (...us) => us.map((u) => seguro(u)).find((u) => u && ehPdf(u)) || "";
  const doiLimpo = (d) => (d ? String(d).trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, "") : "");
  const primeiro = (v) => (Array.isArray(v) ? v[0] : v);
  const ano = (v) => {
    const m = /\b(\d{4})\b/.exec(String(v || ""));
    return m ? Number(m[1]) : null;
  };
  // Resumos vêm, às vezes, com marcação HTML.
  const semHtml = (t) =>
    String(t || "")
      .replace(/<[^>]*>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/\s+/g, " ")
      .trim();

  // "Sobrenome, Nome" vira { nome: "Nome Sobrenome", dado, sobrenome }; sem vírgula, só o nome.
  function autorVirgula(s) {
    const t = String(s || "").trim();
    if (!t) return null;
    const i = t.indexOf(",");
    if (i < 0) return { nome: t };
    const sobrenome = t.slice(0, i).trim();
    const dado = t.slice(i + 1).trim();
    if (!sobrenome || !dado) return { nome: (dado || sobrenome) };
    return { nome: `${dado} ${sobrenome}`, dado, sobrenome };
  }
  const autores = (lista) => (lista || []).map(autorVirgula).filter(Boolean);

  // Intervalo de anos para filtros com colchetes; `aberto` é o símbolo de "sem limite".
  const faixa = (p, aberto, fmt) => `[${p.de ? fmt(p.de, "de") : aberto} TO ${p.ate ? fmt(p.ate, "ate") : aberto}]`;
  const soAno = (a) => String(a);

  // Campos de busca (autor, título, publicação, ISSN, palavras-chave): limpeza para a sintaxe Lucene/Solr.
  const limpo = (t) => String(t || "").replace(/[()"\[\]{}:^~*?\\/!+]/g, " ").replace(/\s+/g, " ").trim();
  const frase = (t) => `"${limpo(t)}"`;
  const palavras = (t) => limpo(t).split(" ").filter(Boolean);
  const palavrasE = (t) => {
    const w = palavras(t);
    return w.length > 1 ? `(${w.join(" AND ")})` : w[0] || "";
  };
  const ROTULO_CAMPO = { aut: "autor", tit: "título", pub: "publicação", issn: "ISSN", kw: "palavras-chave", orcid: "ORCID", inst: "instituição", fomento: "agência de fomento", isbn: "ISBN" };
  const CAMPOS = ["aut", "tit", "pub", "issn", "kw", "orcid", "inst", "fomento", "isbn"];
  const temCampos = (p) => CAMPOS.some((k) => p[k]);
  // Nomes dos campos preenchidos que a fonte não consegue usar.
  const semCampo = (p, aceitos) => CAMPOS.filter((k) => p[k] && !aceitos.includes(k)).map((k) => ROTULO_CAMPO[k]);
  // Junta o termo geral e a cláusula de cada campo preenchido (na sintaxe da base, dada em `mapa`).
  function composto(p, mapa) {
    const partes = [];
    if (p.q) partes.push(`(${p.q})`);
    for (const k of CAMPOS) {
      if (!p[k] || !mapa[k]) continue;
      const c = mapa[k](p[k], p);
      if (c) partes.push(c);
    }
    return partes;
  }

  // Lista de termos separados por vírgula ou ponto e vírgula (sem aspas).
  const itensLista = (t) => String(t || "").split(/[;,\n]/).map((x) => x.replace(/"/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean);
  // Identificador ROR (só o código) dentro de um texto ou URL; "" se não houver.
  const rorDe = (t) => { const m = String(t || "").match(/ror\.org\/([0-9a-z]{9})/i); return m ? m[1].toLowerCase() : ""; };
  // Palavras-chave num campo Lucene/Solr: um termo só (palavras unidas por AND) ou vários termos unidos por AND ou OR.
  function kwLucene(campo, v, p) {
    const it = itensLista(v);
    if (it.length <= 1) return `${campo}:${palavrasE(it[0] || v)}`;
    const op = p.kwop === "OR" ? "OR" : "AND";
    return `(${it.map((x) => `${campo}:${/\s/.test(limpo(x)) ? frase(x) : limpo(x)}`).join(` ${op} `)})`;
  }
  // Várias palavras-chave com OR numa base que só aceita um termo: o operador não pode ser aplicado.
  const kwOrIgnorado = (p) => (p.kwop === "OR" && itensLista(p.kw).length > 1 ? ["palavras-chave (OR)"] : []);
  const MIN_CIT = (p) => Math.max(0, parseInt(p.mincit, 10) || 0);
  // Famílias de licença: valores aceitos por Zenodo e HAL.
  const LICENCA_ZENODO = {
    "cc-by": "metadata.rights.id:(cc-by-4.0 OR cc-by-3.0 OR cc-by-2.5 OR cc-by-2.0)",
    "cc-by-sa": "metadata.rights.id:cc-by-sa-*",
    "cc-by-nc": "metadata.rights.id:cc-by-nc-*",
    cc0: "metadata.rights.id:(cc0-1.0 OR cc-pdm-1.0)",
  };
  const LICENCA_HAL = {
    "cc-by": "licence_s:*creativecommons.org/licenses/by/*",
    "cc-by-sa": "licence_s:*creativecommons.org/licenses/by-sa/*",
    "cc-by-nc": "licence_s:*creativecommons.org/licenses/by-nc*",
    cc0: "licence_s:*creativecommons.org/publicdomain/zero/*",
  };

  const ISO3 = { pt: "por", en: "eng", es: "spa", fr: "fra", de: "deu", it: "ita" };
  const NOME_IDIOMA = { pt: "Portuguese", en: "English", es: "Spanish", fr: "French", de: "German", it: "Italian" };

  /* ---------- BDTD (teses e dissertações brasileiras) ---------- */

  // O campo "description" da BDTD traz o resumo em alguns repositórios e, em outros, só o nome do programa de pós-graduação.
  function resumoBdtd(it) {
    let d = it.rawData && it.rawData.description;
    d = semHtml(Array.isArray(d) ? d[0] : d).replace(/^\[[a-z]{2,3}\]\s*/i, "");
    return d.length < 60 || /^Programa de P[óo]s-Gradua[çc][ãa]o/i.test(d) ? "" : d;
  }

  const bdtd = {
    valor: "bdtd",
    rotulo: "BDTD",
    dica: "teses e dissertações do Brasil",
    max: 10000,
    suporte: ["idioma", "br", "ord", "oa"],
    // Só tem teses e dissertações: outro tipo não retorna nada.
    ignorados(p) {
      const l = semCampo(p, ["aut", "tit", "kw"]);
      if (p.area) l.push("área");
      if (p.ord === "citacoes") l.push("ordenação");
      if (p.lic) l.push("licença");
      return l;
    },
    url(p, base) {
      if (p.tipo && p.tipo !== "tese") return null;
      const partes = [];
      if (p.aut || p.tit || p.kw) {
        // Busca avançada do VuFind: um par (termo, campo) para cada campo preenchido, unidos por AND.
        const pares = [];
        if (p.q) pares.push(["AllFields", p.q]);
        if (p.aut) pares.push(["Author", p.aut]);
        if (p.tit) pares.push(["Title", p.tit]);
        if (p.kw) {
          const it = itensLista(p.kw);
          if (it.length > 1 && p.kwop === "OR") pares.push(["Subject", it.join(" OR ")]);
          else for (const x of it.length ? it : [p.kw]) pares.push(["Subject", x]);
        }
        for (const [campo, v] of pares) partes.push(`lookfor0%5B%5D=${enc(v)}`, `type0%5B%5D=${campo}`);
        partes.push("join=AND");
      } else {
        partes.push(`lookfor=${enc(p.q)}`, "type=AllFields");
      }
      partes.push(`limit=${POR_PAGINA}`, `page=${p.pag}`);
      if (p.de || p.ate) partes.push(`filter%5B%5D=${enc(`publishDate:"${faixa(p, "*", soAno)}"`)}`);
      if (p.idioma && ISO3[p.idioma]) partes.push(`filter%5B%5D=${enc(`language:"${ISO3[p.idioma]}"`)}`);
      const ordem = { recentes: "year", antigos: "year asc" }[p.ord];
      if (ordem) partes.push(`sort=${enc(ordem)}`);
      for (const f of ["id", "title", "authors", "publicationDates", "languages", "urls", "institutions", "formats", "rawData"]) partes.push(`field%5B%5D=${f}`);
      return `${base.replace(/\/$/, "")}/vufind/api/v1/search?${partes.join("&")}`;
    },
    extrair(d) {
      return { total: (d && d.resultCount) || 0, itens: (d && d.records) || [] };
    },
    normalizar(it) {
      const prim = (it.authors && it.authors.primary) || {};
      const url = seguro(it.urls && it.urls[0] && it.urls[0].url);
      const dissertacao = (it.formats || []).includes("masterThesis");
      return {
        id: it.id,
        titulo: String(it.title || "").trim() || "(sem título)",
        autores: autores(Object.keys(prim)),
        fonte: (it.institutions && it.institutions[0]) || "",
        ano: ano(primeiro(it.publicationDates)),
        tipo: "Tese/Dissertação",
        subtipo: dissertacao ? "Dissertação" : "Tese",
        idioma: primeiro(it.languages) || "",
        doi: "",
        url,
        urlPagina: it.id ? `https://bdtd.ibict.br/vufind/Record/${enc(it.id)}` : url,
        urlAberta: url,
        pdf: pdfDe(url),
        aberto: true,
        citacoes: 0,
        resumo: resumoBdtd(it),
        volume: "",
        numero: "",
        paginas: "",
      };
    },
  };

  /* ---------- DOAJ (periódicos de acesso aberto) ---------- */

  const doaj = {
    valor: "doaj",
    rotulo: "DOAJ",
    dica: "periódicos de acesso aberto",
    max: 1000,
    suporte: ["idioma", "oa"],
    ignorados(p) {
      const l = [];
      if (p.area) l.push("área");
      if (p.br) l.push("instituição no Brasil");
      if (p.ord !== "relevancia") l.push("ordenação");
      if (p.lic) l.push("licença");
      return l.concat(semCampo(p, ["aut", "tit", "pub", "issn", "kw"]));
    },
    url(p, base) {
      if (p.tipo && p.tipo !== "artigo") return null; // só artigos
      const partes = composto(p, {
        aut: (v) => `bibjson.author.name:${frase(v)}`,
        tit: (v) => `bibjson.title:${palavrasE(v)}`,
        pub: (v) => `bibjson.journal.title:${frase(v)}`,
        issn: (v) => `bibjson.journal.issns:${frase(v)}`,
        kw: (v, pp) => kwLucene("bibjson.keywords", v, pp),
      });
      // O DOAJ não aceita curinga (*) nos intervalos: usa anos-limite.
      if (p.de || p.ate) partes.push(`bibjson.year:[${p.de || 1000} TO ${p.ate || 2100}]`);
      if (p.idioma) partes.push(`bibjson.journal.language:${p.idioma.toUpperCase()}`);
      return `${base.replace(/\/$/, "")}/api/search/articles/${enc(partes.join(" AND "))}?pageSize=${POR_PAGINA}&page=${p.pag}`;
    },
    extrair(d) {
      return { total: (d && d.total) || 0, itens: (d && d.results) || [] };
    },
    normalizar(it) {
      const b = it.bibjson || {};
      const ids = b.identifier || [];
      const doi = doiLimpo((ids.find((x) => x.type === "doi") || {}).id);
      const texto = (b.link || []).find((l) => l.type === "fulltext");
      const url = seguro(texto && texto.url) || seguro(b.link && b.link[0] && b.link[0].url);
      const pag = b.start_page && b.end_page ? `${b.start_page}-${b.end_page}` : b.start_page || "";
      return {
        id: it.id,
        titulo: String(b.title || "").trim() || "(sem título)",
        autores: (b.author || []).map((a) => autorVirgula(a && a.name)).filter(Boolean),
        fonte: (b.journal && b.journal.title) || "",
        ano: ano(b.year),
        tipo: "Artigo",
        idioma: "",
        doi,
        url: doi ? `https://doi.org/${doi}` : url,
        urlPagina: it.id ? `https://doaj.org/article/${enc(it.id)}` : url,
        urlAberta: url,
        pdf: pdfDe(...(b.link || []).map((l) => l.url)),
        aberto: true,
        citacoes: 0,
        resumo: semHtml(b.abstract),
        volume: (b.journal && b.journal.volume) || "",
        numero: (b.journal && b.journal.number) || "",
        paginas: pag,
      };
    },
  };

  /* ---------- HAL (arquivo aberto francês) ---------- */

  const TIPOS_HAL = { artigo: "ART", livro: "OUV", capitulo: "COUV", tese: "(THESE OR HDR)" };
  const CAMPOS_HAL = "docid,title_s,authFullName_s,producedDateY_i,doiId_s,uri_s,abstract_s,docType_s,language_s,journalTitle_s,fileMain_s,openAccess_bool,volume_s,issue_s,page_s,bookTitle_s";
  const ROTULO_HAL = { ART: "Artigo", OUV: "Livro", COUV: "Capítulo", THESE: "Tese/Dissertação", HDR: "Tese/Dissertação" };

  const hal = {
    valor: "hal",
    rotulo: "HAL",
    dica: "arquivo aberto francês",
    max: 10000,
    suporte: ["idioma", "oa", "ord"],
    ignorados(p) {
      const l = [];
      if (p.area) l.push("área");
      if (p.br) l.push("instituição no Brasil");
      if (p.tipo && !TIPOS_HAL[p.tipo]) l.push("tipo");
      if (p.ord === "citacoes") l.push("ordenação");
      if (p.lic && !LICENCA_HAL[p.lic]) l.push("licença");
      if (rorDe(p.inst)) l.push("instituição (ROR)");
      return l.concat(semCampo(p, ["aut", "tit", "pub", "issn", "kw", "orcid", "inst", "fomento", "isbn"]));
    },
    url(p, base) {
      let q = p.q;
      if (temCampos(p)) {
        q = composto(p, {
          aut: (v) => `authFullName_t:${palavrasE(v)}`,
          tit: (v) => `title_t:${palavrasE(v)}`,
          pub: (v) => `journalTitle_t:${palavrasE(v)}`,
          issn: (v) => `journalIssn_s:${frase(v)}`,
          kw: (v, pp) => kwLucene("keyword_t", v, pp),
          orcid: (v) => `authORCIDIdExt_s:${frase(v)}`,
          inst: (v) => (rorDe(v) ? "" : `structName_t:${frase(v)}`),
          fomento: (v) => `funding_t:${frase(v)}`,
          isbn: (v) => `isbn_s:${limpo(v)}`,
        }).join(" AND ");
      }
      const partes = [`q=${enc(q)}`, "wt=json", `rows=${POR_PAGINA}`, `start=${(p.pag - 1) * POR_PAGINA}`, `fl=${enc(CAMPOS_HAL)}`];
      if (p.de || p.ate) partes.push(`fq=${enc(`producedDateY_i:${faixa(p, "*", soAno)}`)}`);
      if (p.idioma) partes.push(`fq=${enc(`language_s:${p.idioma}`)}`);
      if (p.oa) partes.push(`fq=${enc("openAccess_bool:true")}`);
      if (p.lic && LICENCA_HAL[p.lic]) partes.push(`fq=${enc(LICENCA_HAL[p.lic])}`);
      if (p.tipo && TIPOS_HAL[p.tipo]) partes.push(`fq=${enc(`docType_s:${TIPOS_HAL[p.tipo]}`)}`);
      const ordem = { recentes: "producedDateY_i desc", antigos: "producedDateY_i asc" }[p.ord];
      if (ordem) partes.push(`sort=${enc(ordem)}`);
      return `${base.replace(/\/$/, "")}/search/?${partes.join("&")}`;
    },
    extrair(d) {
      const r = (d && d.response) || {};
      return { total: r.numFound || 0, itens: r.docs || [] };
    },
    normalizar(it) {
      const doi = doiLimpo(it.doiId_s);
      const pagina = seguro(it.uri_s);
      const pdf = seguro(it.fileMain_s);
      return {
        id: it.docid ? `hal-${it.docid}` : doi,
        titulo: String(primeiro(it.title_s) || "").trim() || "(sem título)",
        autores: (it.authFullName_s || []).map((n) => ({ nome: String(n).trim() })).filter((a) => a.nome),
        fonte: it.journalTitle_s || primeiro(it.bookTitle_s) || "",
        ano: ano(it.producedDateY_i),
        tipo: ROTULO_HAL[it.docType_s] || "",
        idioma: primeiro(it.language_s) || "",
        doi,
        url: doi ? `https://doi.org/${doi}` : pagina,
        urlPagina: pagina,
        urlAberta: pdf || (it.openAccess_bool ? pagina : ""),
        pdf,
        aberto: !!(it.openAccess_bool || pdf),
        citacoes: 0,
        resumo: semHtml(primeiro(it.abstract_s)),
        volume: primeiro(it.volume_s) || "",
        numero: primeiro(it.issue_s) || "",
        paginas: String(it.page_s || "").replace(/\s+/g, "").replace(/[–—]/g, "-"),
      };
    },
  };

  /* ---------- OpenAIRE (produção científica europeia e de repositórios) ---------- */

  const TIPOS_OPENAIRE = { artigo: "Article", livro: "Book", tese: "Thesis", preprint: "Preprint" };

  const openaire = {
    valor: "openaire",
    rotulo: "OpenAIRE",
    dica: "repositórios e projetos europeus",
    max: 10000,
    suporte: ["idioma", "oa", "ord"],
    ignorados(p) {
      const l = [];
      if (p.area) l.push("área");
      if (p.br) l.push("instituição no Brasil");
      if (p.tipo && !TIPOS_OPENAIRE[p.tipo]) l.push("tipo");
      if (p.lic) l.push("licença");
      if (p.inst && !rorDe(p.inst)) l.push("instituição (só ROR)");
      return l.concat(semCampo(p, ["aut", "tit", "pub", "kw", "orcid", "inst"]), kwOrIgnorado(p));
    },
    url(p, base) {
      const partes = [];
      if (p.q) partes.push(`search=${enc(p.q)}`);
      partes.push("type=publication", `pageSize=${POR_PAGINA}`, `page=${p.pag}`);
      if (p.aut) partes.push(`authorFullName=${enc(limpo(p.aut))}`);
      if (p.tit) partes.push(`mainTitle=${enc(limpo(p.tit))}`);
      if (p.kw) partes.push(`subjects=${enc(itensLista(p.kw).map(limpo).join(" "))}`);
      if (p.orcid) partes.push(`authorId=${enc(p.orcid)}`);
      if (rorDe(p.inst)) partes.push(`rorId=${enc("https://ror.org/" + rorDe(p.inst))}`);
      if (p.rev) partes.push("isPeerReviewed=true");
      if (p.pub) partes.push(`publisher=${enc(limpo(p.pub))}`);
      if (p.de) partes.push(`fromPublicationYear=${p.de}`);
      if (p.ate) partes.push(`toPublicationYear=${p.ate}`);
      if (p.idioma && NOME_IDIOMA[p.idioma]) partes.push(`language=${NOME_IDIOMA[p.idioma]}`);
      if (p.oa) partes.push(`accessRightLabel=${enc("Open Access")}`);
      if (p.tipo && TIPOS_OPENAIRE[p.tipo]) partes.push(`instanceType=${enc(TIPOS_OPENAIRE[p.tipo])}`);
      const ordem = { citacoes: "citationCount DESC", recentes: "publicationDate DESC", antigos: "publicationDate ASC" }[p.ord];
      if (ordem) partes.push(`sortBy=${enc(ordem)}`);
      return `${base.replace(/\/$/, "")}/graph/v3/research-products?${partes.join("&")}`;
    },
    extrair(d) {
      return { total: (d && d.header && d.header.numFound) || 0, itens: (d && d.results) || [] };
    },
    normalizar(it) {
      const pidDoi = (it.pids || []).find((x) => x.scheme === "doi");
      const insts = it.instances || [];
      let doi = doiLimpo(pidDoi && pidDoi.value);
      if (!doi) {
        for (const i of insts) {
          const alt = (i.alternateIdentifiers || []).find((x) => x.scheme === "doi");
          if (alt) { doi = doiLimpo(alt.value); break; }
        }
      }
      const urls = insts.flatMap((i) => i.urls || []).map(seguro).filter(Boolean);
      const aberta = insts.find((i) => i.accessRight && /^open/i.test(i.accessRight.label || "") && (i.urls || []).length);
      const urlAberta = aberta ? seguro(aberta.urls[0]) : "";
      const tipos = insts.map((i) => i.type).filter(Boolean);
      const rotulo = ["Thesis", "Doctoral thesis", "Master thesis"].some((t) => tipos.includes(t)) ? "Tese/Dissertação"
        : tipos.includes("Preprint") ? "Preprint"
        : tipos.includes("Book") ? "Livro"
        : tipos.includes("Part of book or chapter of book") ? "Capítulo"
        : tipos.includes("Article") ? "Artigo" : "";
      const aut = (it.authors || []).map((a) => autorVirgula(a.fullName || [a.name, a.surname].filter(Boolean).join(" "))).filter(Boolean);
      return {
        id: it.id,
        titulo: String(it.mainTitle || "").trim() || "(sem título)",
        autores: aut,
        fonte: (it.container && it.container.name) || it.publisher || "",
        ano: ano(it.publicationDate),
        tipo: rotulo,
        idioma: (it.language && it.language.code) || "",
        doi,
        url: doi ? `https://doi.org/${doi}` : urls[0] || "",
        urlPagina: it.id ? `https://explore.openaire.eu/search/publication?articleId=${enc(it.id)}` : "",
        urlAberta,
        pdf: pdfDe(...urls),
        aberto: !!(urlAberta || (it.bestAccessRight && /^open/i.test(it.bestAccessRight.label || ""))),
        citacoes: (it.indicators && it.indicators.citationImpact && it.indicators.citationImpact.citationCount) || 0,
        resumo: semHtml(primeiro(it.descriptions)),
        volume: (it.container && it.container.vol) || "",
        numero: (it.container && it.container.iss) || "",
        paginas: it.container && it.container.sp ? `${it.container.sp}${it.container.ep ? "-" + it.container.ep : ""}` : "",
      };
    },
  };

  /* ---------- Europe PMC (inclui o PubMed) ---------- */

  const ISO_EPMC = { pt: "por", en: "eng", es: "spa", fr: "fre", de: "ger", it: "ita" };

  const europepmc = {
    valor: "europepmc",
    rotulo: "Europe PMC",
    dica: "ciências da vida e saúde, inclui PubMed",
    max: 10000,
    suporte: ["idioma", "oa", "ord"],
    ignorados(p) {
      const l = [];
      if (p.area) l.push("área");
      if (p.br) l.push("instituição no Brasil");
      return l;
    },
    url(p, base) {
      if (p.tipo && p.tipo !== "artigo" && p.tipo !== "preprint" && p.tipo !== "revisao") return null;
      const f = composto(p, {
        aut: (v) => `AUTH:${frase(v)}`,
        tit: (v) => palavras(v).map((w) => `TITLE:${w}`).join(" AND "),
        pub: (v) => `JOURNAL:${frase(v)}`,
        issn: (v) => `ISSN:${limpo(v)}`,
        kw: (v, pp) => {
          const it = itensLista(v);
          if (it.length <= 1) return `KW:${frase(it[0] || v)}`;
          return `(${it.map((x) => `KW:${frase(x)}`).join(p.kwop === "OR" ? " OR " : " AND ")})`;
        },
        orcid: (v) => `AUTHORID:${frase(v)}`,
        inst: (v) => (rorDe(v) ? "" : `AFF:${frase(v)}`),
        fomento: (v) => `GRANT_AGENCY:${frase(v)}`,
      });
      if (p.de || p.ate) f.push(`PUB_YEAR:${faixa(p, "*", soAno)}`);
      if (p.idioma && ISO_EPMC[p.idioma]) f.push(`LANG:${ISO_EPMC[p.idioma]}`);
      if (p.oa) f.push("OPEN_ACCESS:y");
      if (p.tipo === "preprint") f.push("SRC:PPR");
      else if (p.tipo === "artigo") f.push("NOT SRC:PPR");
      else if (p.tipo === "revisao") f.push('PUB_TYPE:"Review"');
      if (MIN_CIT(p) > 0) f.push(`CITED:[${MIN_CIT(p)} TO *]`);
      if (p.retr === true) f.push('NOT PUB_TYPE:"Retracted Publication"');
      if (p.rev && p.tipo !== "preprint" && p.tipo !== "artigo") f.push("NOT SRC:PPR");
      const ex = itensLista(p.excluir).map(limpo).filter(Boolean);
      if (ex.length) f.push(`NOT (${ex.map((x) => (/\s/.test(x) ? `"${x}"` : x)).join(" OR ")})`);
      let q = f.join(" AND ");
      const ordem = { citacoes: "sort_cited:y", recentes: "sort_date:y", antigos: "sort_date:y" }[p.ord];
      if (ordem) q += ` ${ordem}`;
      return `${base.replace(/\/$/, "")}/europepmc/webservices/rest/search?query=${enc(q)}&format=json&resultType=core&pageSize=${POR_PAGINA}&page=${p.pag}`;
    },
    extrair(d) {
      return { total: (d && d.hitCount) || 0, itens: (d && d.resultList && d.resultList.result) || [] };
    },
    normalizar(it) {
      const doi = doiLimpo(it.doi);
      const lista = (it.authorList && it.authorList.author) || [];
      const aut = lista.length
        ? lista.map((a) => {
            if (a.collectiveName) return { nome: a.collectiveName, entidade: true };
            const sobrenome = a.lastName || "";
            const dado = a.firstName || a.initials || "";
            if (sobrenome && dado) return { nome: `${dado} ${sobrenome}`, dado, sobrenome };
            return { nome: a.fullName || sobrenome };
          }).filter((a) => a.nome)
        : String(it.authorString || "").replace(/\.$/, "").split(/,\s*/).filter(Boolean).map((n) => ({ nome: n }));
      const ji = it.journalInfo || {};
      const pagina = it.source && it.id ? `https://europepmc.org/article/${enc(it.source)}/${enc(it.id)}` : "";
      const textos = (it.fullTextUrlList && it.fullTextUrlList.fullTextUrl) || [];
      const pdf = textos.find((u) => u.availabilityCode === "OA" || u.availability === "Open access");
      const pdfDireto = textos.find((u) => u.documentStyle === "pdf" && (u.availabilityCode === "OA" || u.availability === "Open access"));
      const aberto = it.isOpenAccess === "Y";
      return {
        id: it.id,
        titulo: semHtml(it.title).replace(/\.$/, "") || "(sem título)",
        autores: aut,
        fonte: (ji.journal && ji.journal.title) || (it.source === "PPR" ? "Preprint" : ""),
        ano: ano(it.pubYear) || ano(it.firstPublicationDate),
        tipo: it.source === "PPR" ? "Preprint" : "Artigo",
        idioma: it.language || "",
        doi,
        url: doi ? `https://doi.org/${doi}` : pagina,
        urlPagina: pagina,
        urlAberta: aberto ? seguro(pdf && pdf.url) || pagina : "",
        pdf: aberto ? seguro(pdfDireto && pdfDireto.url) : "",
        aberto,
        citacoes: it.citedByCount || 0,
        resumo: semHtml(it.abstractText),
        volume: ji.volume || "",
        numero: ji.issue || "",
        paginas: String(it.pageInfo || "").replace(/\s+/g, "").replace(/[–—]/g, "-"),
      };
    },
  };

  /* ---------- DataCite (conjuntos de dados, teses e textos com DOI de repositórios) ---------- */

  const TIPOS_DATACITE = { artigo: "journal-article", livro: "book", capitulo: "book-chapter", tese: "dissertation", preprint: "preprint" };
  const ROTULO_DATACITE = {
    JournalArticle: "Artigo", Book: "Livro", BookChapter: "Capítulo", Dissertation: "Tese/Dissertação", Preprint: "Preprint",
  };

  const datacite = {
    valor: "datacite",
    rotulo: "DataCite",
    dica: "DOIs de repositórios e dados",
    max: 10000,
    suporte: ["idioma", "ord"],
    ignorados(p) {
      const l = [];
      if (p.area) l.push("área");
      if (p.oa) l.push("acesso aberto");
      if (p.br) l.push("instituição no Brasil");
      if (p.tipo && !TIPOS_DATACITE[p.tipo]) l.push("tipo");
      if (p.lic) l.push("licença");
      if (rorDe(p.inst)) l.push("instituição (ROR)");
      return l.concat(semCampo(p, ["aut", "tit", "kw", "orcid", "inst", "fomento"]));
    },
    url(p, base) {
      let q = p.q;
      if (temCampos(p) || MIN_CIT(p) > 0) {
        const cl = composto(p, {
          aut: (v) => `creators.name:${frase(v)}`,
          tit: (v) => `titles.title:${palavrasE(v)}`,
          kw: (v, pp) => kwLucene("subjects.subject", v, pp),
          orcid: (v) => `creators.nameIdentifiers.nameIdentifier:*${limpo(v)}`,
          inst: (v) => (rorDe(v) ? "" : `creators.affiliation.name:${frase(v)}`),
          fomento: (v) => `fundingReferences.funderName:${frase(v)}`,
        });
        if (MIN_CIT(p) > 0) cl.push(`citationCount:[${MIN_CIT(p)} TO *]`);
        q = cl.join(" AND ");
      }
      const partes = [`query=${enc(q)}`, `page%5Bsize%5D=${POR_PAGINA}`, `page%5Bnumber%5D=${p.pag}`];
      if (p.de || p.ate) partes.push(`published=${p.de || 1000},${p.ate || 2100}`);
      if (p.idioma) partes.push(`language=${p.idioma}`);
      if (p.tipo && TIPOS_DATACITE[p.tipo]) partes.push(`resource-type-id=${TIPOS_DATACITE[p.tipo]}`);
      const ordem = { citacoes: "-citation-count", recentes: "-published", antigos: "published" }[p.ord];
      if (ordem) partes.push(`sort=${ordem}`);
      return `${base.replace(/\/$/, "")}/dois?${partes.join("&")}`;
    },
    extrair(d) {
      return { total: (d && d.meta && d.meta.total) || 0, itens: (d && d.data) || [] };
    },
    normalizar(it) {
      const a = it.attributes || {};
      const doi = doiLimpo(a.doi);
      const tipoGeral = a.types && a.types.resourceTypeGeneral;
      const aut = (a.creators || []).map((c) => {
        if (c.nameType === "Organizational") return { nome: c.name, entidade: true };
        if (c.familyName && c.givenName) return { nome: `${c.givenName} ${c.familyName}`, dado: c.givenName, sobrenome: c.familyName };
        return autorVirgula(c.name);
      }).filter((x) => x && x.nome);
      const desc = (a.descriptions || []).find((d) => d.descriptionType === "Abstract") || (a.descriptions || [])[0];
      const direitos = (a.rightsList || []).some((r) => /open/i.test(`${r.rights || ""} ${r.rightsUri || ""}`) || /creativecommons/i.test(r.rightsUri || ""));
      const tit = (a.titles || []).find((t) => t.title) || {};
      return {
        id: it.id || doi,
        titulo: semHtml(tit.title) || "(sem título)",
        autores: aut,
        fonte: (a.container && a.container.title) || a.publisher || "",
        ano: ano(a.publicationYear),
        tipo: ROTULO_DATACITE[tipoGeral] || "",
        idioma: a.language || "",
        doi,
        url: doi ? `https://doi.org/${doi}` : seguro(a.url),
        urlPagina: seguro(a.url),
        urlAberta: direitos ? seguro(a.url) : "",
        aberto: direitos,
        citacoes: a.citationCount || 0,
        resumo: semHtml(desc && desc.description),
        volume: (a.container && a.container.volume) || "",
        numero: (a.container && a.container.issue) || "",
        paginas: (a.container && a.container.firstPage) ? `${a.container.firstPage}${a.container.lastPage ? "-" + a.container.lastPage : ""}` : "",
      };
    },
  };

  /* ---------- Zenodo (repositório do CERN) ---------- */

  const TIPOS_ZENODO = { artigo: "article", livro: "book", capitulo: "section", tese: "thesis", preprint: "preprint" };
  const ROTULO_ZENODO = { article: "Artigo", book: "Livro", section: "Capítulo", thesis: "Tese/Dissertação", preprint: "Preprint" };

  const zenodo = {
    valor: "zenodo",
    rotulo: "Zenodo",
    dica: "repositório do CERN",
    max: 10000,
    suporte: ["oa", "ord"],
    ignorados(p) {
      const l = [];
      if (p.idioma) l.push("idioma");
      if (p.area) l.push("área");
      if (p.br) l.push("instituição no Brasil");
      if (p.ord === "citacoes") l.push("ordenação");
      if (p.tipo && !TIPOS_ZENODO[p.tipo]) l.push("tipo");
      if (rorDe(p.inst)) l.push("instituição (ROR)");
      return l.concat(semCampo(p, ["aut", "tit", "pub", "kw", "orcid", "inst"]));
    },
    url(p, base) {
      const cl = composto(p, {
        aut: (v) => `creators.name:${frase(v)}`,
        tit: (v) => `title:${palavrasE(v)}`,
        pub: (v) => `journal.title:${frase(v)}`,
        kw: (v, pp) => kwLucene("keywords", v, pp),
        orcid: (v) => `creators.orcid:${frase(v)}`,
        inst: (v) => (rorDe(v) ? "" : `creators.affiliation:${frase(v)}`),
      });
      if (p.lic && LICENCA_ZENODO[p.lic]) cl.push(LICENCA_ZENODO[p.lic]);
      if (p.de || p.ate) cl.push(`publication_date:[${p.de ? p.de + "-01-01" : "*"} TO ${p.ate ? p.ate + "-12-31" : "*"}]`);
      const q = cl.join(" AND ");
      const partes = [`q=${enc(q)}`, "type=publication", `size=${POR_PAGINA}`, `page=${p.pag}`];
      if (p.tipo && TIPOS_ZENODO[p.tipo]) partes.push(`subtype=${TIPOS_ZENODO[p.tipo]}`);
      if (p.oa) partes.push("access_right=open");
      const ordem = { recentes: "mostrecent", antigos: "-mostrecent" }[p.ord];
      if (ordem) partes.push(`sort=${ordem}`);
      return `${base.replace(/\/$/, "")}/api/records?${partes.join("&")}`;
    },
    extrair(d) {
      const h = (d && d.hits) || {};
      return { total: typeof h.total === "number" ? h.total : (h.total && h.total.value) || 0, itens: h.hits || [] };
    },
    normalizar(it) {
      const m = it.metadata || {};
      const doi = doiLimpo(it.doi || m.doi);
      const pagina = seguro(it.links && it.links.self_html) || (it.id ? `https://zenodo.org/records/${it.id}` : "");
      const aberto = m.access_right === "open";
      return {
        id: it.id ? `zenodo-${it.id}` : doi,
        titulo: semHtml(m.title) || "(sem título)",
        autores: (m.creators || []).map((c) => autorVirgula(c && c.name)).filter(Boolean),
        fonte: m.journal_title || m.imprint_publisher || m.meeting_title || "",
        ano: ano(m.publication_date),
        tipo: ROTULO_ZENODO[m.resource_type && m.resource_type.subtype] || "",
        idioma: m.language || "",
        doi,
        url: doi ? `https://doi.org/${doi}` : pagina,
        urlPagina: pagina,
        urlAberta: aberto ? pagina : "",
        pdf: aberto ? pdfDe(...(it.files || []).map((f) => f && f.links && f.links.self)) : "",
        aberto,
        citacoes: 0,
        resumo: semHtml(m.description),
        volume: m.journal_volume || "",
        numero: m.journal_issue || "",
        paginas: String(m.journal_pages || m.partof_pages || "").replace(/\s+/g, "").replace(/[–—]/g, "-"),
      };
    },
  };


  /* ---------- Oasisbr (IBICT: revistas, repositórios e teses do Brasil e de Portugal) ---------- */

  const FORMATOS_OASISBR = { artigo: ["article"], livro: ["book"], capitulo: ["bookPart"], tese: ["masterThesis", "doctoralThesis"], preprint: ["preprint"] };
  const ROTULO_OASISBR = {
    article: "Artigo", book: "Livro", bookPart: "Capítulo", masterThesis: "Tese/Dissertação", doctoralThesis: "Tese/Dissertação",
    bachelorThesis: "Trabalho de conclusão", conferenceObject: "Trabalho em evento", preprint: "Preprint", report: "Relatório", workingPaper: "Texto para discussão",
  };
  const ISO3_PARA_2 = { por: "pt", eng: "en", spa: "es", fra: "fr", ger: "de", deu: "de", ita: "it" };
  const ISO2_OASISBR = { pt: "por", en: "eng", es: "spa", fr: "fra", de: "ger", it: "ita" };
  const CAMPOS_OASISBR = ["id", "title", "authors", "urls", "publicationDates", "languages", "formats", "summary", "rawData"];

  const oasisbr = {
    valor: "oasisbr",
    rotulo: "Oasisbr",
    dica: "revistas, repositórios e teses do Brasil",
    max: 10000,
    suporte: ["idioma", "ord"],
    ignorados(p) {
      const l = [];
      if (p.area) l.push("área");
      if (p.oa) l.push("acesso aberto");
      if (p.br) l.push("instituição no Brasil");
      if (p.ord === "citacoes" || p.ord === "antigos") l.push("ordenação");
      if (p.tipo && !FORMATOS_OASISBR[p.tipo]) l.push("tipo");
      if (p.lic) l.push("licença");
      return l.concat(semCampo(p, ["aut", "tit", "pub", "kw"]));
    },
    url(p, base) {
      const cl = composto(p, {
        aut: (v) => `author:${frase(v)}`,
        tit: (v) => `title:${palavrasE(v)}`,
        pub: (v) => frase(v),
        kw: (v, pp) => {
          const it = itensLista(v);
          if (it.length <= 1) return `topic:${palavrasE(it[0] || v)}`;
          return `(${it.map((x) => `topic:${/\s/.test(limpo(x)) ? frase(x) : limpo(x)}`).join(pp.kwop === "OR" ? " OR " : " AND ")})`;
        },
      });
      let q = cl.join(" AND ") || "*:*";
      const ex = itensLista(p.excluir).map(limpo).filter(Boolean);
      if (ex.length && cl.length) q += ` NOT (${ex.map((x) => (/\s/.test(x) ? `"${x}"` : x)).join(" OR ")})`;
      const partes = [`lookfor=${enc(q)}`, "type=AllFields", `page=${p.pag}`, `limit=${POR_PAGINA}`];
      if (p.tipo && FORMATOS_OASISBR[p.tipo]) {
        for (const f of FORMATOS_OASISBR[p.tipo]) partes.push(`filter[]=${enc((FORMATOS_OASISBR[p.tipo].length > 1 ? "~" : "") + `format:"${f}"`)}`);
      }
      if (p.idioma && ISO2_OASISBR[p.idioma]) partes.push(`filter[]=${enc(`language:"${ISO2_OASISBR[p.idioma]}"`)}`);
      if (p.de || p.ate) partes.push(`filter[]=${enc(`publishDate:[${p.de || "*"} TO ${p.ate || "*"}]`)}`);
      if (p.ord === "recentes") partes.push("sort=year");
      for (const c of CAMPOS_OASISBR) partes.push(`field[]=${c}`);
      return `${base.replace(/\/$/, "")}/vufind/api/v1/search?${partes.join("&")}`;
    },
    extrair(d) {
      return { total: (d && d.resultCount) || 0, itens: (d && d.records) || [] };
    },
    normalizar(it) {
      const raw = it.rawData || {};
      const ids = [].concat(raw.identifier_str_mv || [], raw["dc.identifier.uri.fl_str_mv"] || []).join(" ");
      const m = /10\.\d{4,9}\/[^\s"<>|]+/.exec(ids);
      const doi = m ? doiLimpo(m[0].replace(/[.,;)\]]+$/, "")) : "";
      const links = (it.urls || []).map((u) => seguro(u && u.url)).filter(Boolean);
      const a = it.authors || {};
      const nomes = Object.keys(a.primary || {}).concat(Object.keys(a.secondary || {}));
      const aut = nomes.map((n) => autorVirgula(String(n).split(";")[0])).filter(Boolean);
      const fontes = (raw["dc.source.none.fl_str_mv"] || []).map((x) => String(x).split(";")[0].trim());
      const fonte = fontes.find((x) => x && !/^(reponame|instname|instacron):/i.test(x) && !/^\d{4}-\d{3}[\dX]$/i.test(x)) || raw.network_name_str || "";
      const formato = (it.formats || [])[0];
      const pagina = it.id ? `https://oasisbr.ibict.br/vufind/Record/${enc(it.id)}` : "";
      return {
        id: it.id ? `oasisbr-${it.id}` : doi,
        titulo: semHtml(it.title) || "(sem título)",
        autores: aut,
        fonte,
        ano: ano(primeiro(it.publicationDates)),
        tipo: ROTULO_OASISBR[formato] || "",
        subtipo: formato === "masterThesis" ? "Dissertação" : formato === "doctoralThesis" ? "Tese" : undefined,
        idioma: ISO3_PARA_2[primeiro(it.languages)] || "",
        doi,
        url: doi ? `https://doi.org/${doi}` : links[0] || pagina,
        urlPagina: pagina,
        urlAberta: links[0] || "",
        pdf: pdfDe(...links),
        aberto: !!links[0],
        citacoes: 0,
        resumo: semHtml(primeiro(it.summary)),
      };
    },
  };

  /* ---------- Open Library (catálogo de livros) ---------- */

  const CAMPOS_OL = "key,title,author_name,first_publish_year,isbn,language,publisher,ia,has_fulltext,subject";
  const openlibrary = {
    valor: "openlibrary",
    rotulo: "Open Library",
    dica: "catálogo de livros",
    max: 10000,
    suporte: ["idioma", "oa", "ord"],
    ignorados(p) {
      const l = [];
      if (p.area) l.push("área");
      if (p.br) l.push("instituição no Brasil");
      if (p.ord === "citacoes") l.push("ordenação");
      if (p.lic) l.push("licença");
      return l.concat(semCampo(p, ["aut", "tit", "pub", "kw", "isbn"]));
    },
    // Só tem livros: outro tipo não retorna nada.
    url(p, base) {
      if (p.tipo && p.tipo !== "livro") return null;
      const cl = composto(p, {
        aut: (v) => `author_name:${frase(v)}`,
        tit: (v) => `title:${palavrasE(v)}`,
        pub: (v) => `publisher:${frase(v)}`,
        kw: (v, pp) => {
          const it = itensLista(v);
          if (it.length <= 1) return `subject:${palavrasE(it[0] || v)}`;
          return `(${it.map((x) => `subject:${/\s/.test(limpo(x)) ? frase(x) : limpo(x)}`).join(pp.kwop === "OR" ? " OR " : " AND ")})`;
        },
        isbn: (v) => `isbn:${limpo(v)}`,
      });
      if (p.de || p.ate) cl.push(`first_publish_year:[${p.de || 1000} TO ${p.ate || 2100}]`);
      if (p.idioma && ISO3[p.idioma]) cl.push(`language:${ISO3[p.idioma]}`);
      if (p.oa) cl.push("has_fulltext:true");
      const partes = [`q=${enc(cl.join(" AND "))}`, `page=${p.pag}`, `limit=${POR_PAGINA}`, `fields=${CAMPOS_OL}`];
      if (p.ord === "recentes") partes.push("sort=new");
      else if (p.ord === "antigos") partes.push("sort=old");
      return `${base.replace(/\/$/, "")}/search.json?${partes.join("&")}`;
    },
    extrair(d) {
      return { total: (d && d.numFound) || 0, itens: (d && d.docs) || [] };
    },
    normalizar(it) {
      const pagina = it.key ? `https://openlibrary.org${it.key}` : "";
      const ia = primeiro(it.ia);
      return {
        id: it.key ? `ol-${it.key}` : "",
        titulo: semHtml(it.title) || "(sem título)",
        autores: (it.author_name || []).map((n) => autorVirgula(n)).filter(Boolean),
        fonte: primeiro(it.publisher) || "",
        ano: ano(it.first_publish_year),
        tipo: "Livro",
        idioma: ISO3_PARA_2[primeiro(it.language)] || "",
        doi: "",
        url: pagina,
        urlPagina: pagina,
        urlAberta: it.has_fulltext && ia ? `https://archive.org/details/${enc(ia)}` : "",
        pdf: "",
        aberto: !!it.has_fulltext,
        citacoes: 0,
        resumo: "",
      };
    },
  };

  /* ---------- Internet Archive (livros, periódicos e documentos digitalizados) ---------- */

  const NOME_IA = { pt: "(por OR Portuguese)", en: "(eng OR English)", es: "(spa OR Spanish)", fr: "(fra OR fre OR French)", de: "(ger OR deu OR German)", it: "(ita OR Italian)" };
  const CAMPOS_IA = ["identifier", "title", "creator", "year", "language", "description", "publisher", "mediatype"];
  const internetarchive = {
    valor: "internetarchive",
    rotulo: "Internet Archive",
    dica: "acervo digitalizado e fontes primárias",
    max: 10000,
    suporte: ["idioma", "ord"],
    ignorados(p) {
      const l = [];
      if (p.area) l.push("área");
      if (p.oa) l.push("acesso aberto");
      if (p.br) l.push("instituição no Brasil");
      if (p.ord === "citacoes") l.push("ordenação");
      if (p.tipo) l.push("tipo");
      if (p.lic) l.push("licença");
      return l.concat(semCampo(p, ["aut", "tit", "pub", "kw", "isbn"]));
    },
    url(p, base) {
      const cl = composto(p, {
        aut: (v) => `creator:${frase(v)}`,
        tit: (v) => `title:${palavrasE(v)}`,
        pub: (v) => `publisher:${frase(v)}`,
        kw: (v, pp) => {
          const it = itensLista(v);
          if (it.length <= 1) return `subject:${palavrasE(it[0] || v)}`;
          return `(${it.map((x) => `subject:${/\s/.test(limpo(x)) ? frase(x) : limpo(x)}`).join(pp.kwop === "OR" ? " OR " : " AND ")})`;
        },
        isbn: (v) => `isbn:${limpo(v)}`,
      });
      cl.push("mediatype:texts");
      if (p.de || p.ate) cl.push(`year:[${p.de || 1000} TO ${p.ate || 2100}]`);
      if (p.idioma && NOME_IA[p.idioma]) cl.push(`language:${NOME_IA[p.idioma]}`);
      const partes = [`q=${enc(cl.join(" AND "))}`, `rows=${POR_PAGINA}`, `page=${p.pag}`, "output=json"];
      for (const c of CAMPOS_IA) partes.push(`fl[]=${c}`);
      if (p.ord === "recentes") partes.push("sort[]=date+desc");
      else if (p.ord === "antigos") partes.push("sort[]=date+asc");
      return `${base.replace(/\/$/, "")}/advancedsearch.php?${partes.join("&")}`;
    },
    extrair(d) {
      const r = (d && d.response) || {};
      return { total: r.numFound || 0, itens: r.docs || [] };
    },
    normalizar(it) {
      const pagina = it.identifier ? `https://archive.org/details/${enc(it.identifier)}` : "";
      const lang = String(primeiro(it.language) || "").toLowerCase();
      const idioma = ISO3_PARA_2[lang] || ({ portuguese: "pt", english: "en", spanish: "es", french: "fr", german: "de", italian: "it" }[lang]) || "";
      const cri = Array.isArray(it.creator) ? it.creator : it.creator ? [it.creator] : [];
      return {
        id: it.identifier ? `ia-${it.identifier}` : "",
        titulo: semHtml(primeiro(it.title)) || "(sem título)",
        autores: cri.map((n) => autorVirgula(n)).filter(Boolean),
        fonte: semHtml(primeiro(it.publisher)),
        ano: ano(it.year),
        tipo: "",
        idioma,
        doi: "",
        url: pagina,
        urlPagina: pagina,
        urlAberta: pagina,
        pdf: "",
        aberto: true,
        citacoes: 0,
        resumo: semHtml(Array.isArray(it.description) ? it.description.join(" ") : it.description).slice(0, 1200),
      };
    },
  };

  /* ---------- recortes do DataCite (arXiv e Figshare, pelo prefixo do DOI) ---------- */

  function recorteDataCite(valor, rotulo, dica, prefixo, tipoFixo) {
    return {
      ...datacite,
      valor,
      rotulo,
      dica,
      ignorados: (p) => datacite.ignorados(p),
      url(p, base) {
        if (p.tipo && tipoFixo && p.tipo !== tipoFixo) return null;
        const u = datacite.url(tipoFixo ? { ...p, tipo: "" } : p, base);
        return u ? `${u}&prefix=${prefixo}` : null;
      },
      normalizar(it) {
        const r = datacite.normalizar(it);
        return tipoFixo === "preprint" ? { ...r, tipo: "Preprint", aberto: true, urlAberta: r.urlPagina || r.url } : r;
      },
    };
  }
  const arxiv = recorteDataCite("arxiv", "arXiv", "preprints de exatas e computação", "10.48550", "preprint");
  const figshare = recorteDataCite("figshare", "Figshare", "dados e outros materiais", "10.6084", "");

  /* ---------- INSPIRE-HEP (física de altas energias) ---------- */

  const inspire = {
    valor: "inspire",
    rotulo: "INSPIRE-HEP",
    dica: "física de altas energias",
    max: 10000,
    suporte: ["ord"],
    ignorados(p) {
      const l = [];
      if (p.idioma) l.push("idioma");
      if (p.area) l.push("área");
      if (p.oa) l.push("acesso aberto");
      if (p.br) l.push("instituição no Brasil");
      if (p.tipo) l.push("tipo");
      if (p.lic) l.push("licença");
      if (p.ord === "antigos") l.push("ordenação");
      return l.concat(semCampo(p, ["aut", "tit"]));
    },
    url(p, base) {
      const cl = composto(p, { aut: (v) => `a ${frase(v)}`, tit: (v) => `t ${frase(v)}` });
      if (p.de) cl.push(`de >= ${p.de}`);
      if (p.ate) cl.push(`de <= ${p.ate}`);
      const partes = [`q=${enc(cl.join(" and "))}`, `size=${POR_PAGINA}`, `page=${p.pag}`];
      const ordem = { citacoes: "mostcited", recentes: "mostrecent" }[p.ord];
      if (ordem) partes.push(`sort=${ordem}`);
      return `${base.replace(/\/$/, "")}/api/literature?${partes.join("&")}`;
    },
    extrair(d) {
      const h = (d && d.hits) || {};
      return { total: h.total || 0, itens: h.hits || [] };
    },
    normalizar(it) {
      const m = it.metadata || {};
      const pub = (m.publication_info || [])[0] || {};
      const doi = doiLimpo(((m.dois || [])[0] || {}).value);
      const ax = ((m.arxiv_eprints || [])[0] || {}).value;
      const pagina = m.control_number ? `https://inspirehep.net/literature/${m.control_number}` : "";
      return {
        id: m.control_number ? `inspire-${m.control_number}` : doi,
        titulo: semHtml(((m.titles || [])[0] || {}).title) || "(sem título)",
        autores: (m.authors || []).map((a) => autorVirgula(a && a.full_name)).filter(Boolean),
        fonte: pub.journal_title || "",
        ano: ano(pub.year) || ano(m.earliest_date),
        tipo: (m.document_type || []).includes("article") ? "Artigo" : "",
        idioma: "",
        doi,
        url: doi ? `https://doi.org/${doi}` : pagina,
        urlPagina: pagina,
        urlAberta: ax ? `https://arxiv.org/abs/${ax}` : "",
        pdf: ax ? `https://arxiv.org/pdf/${ax}` : "",
        aberto: !!ax,
        citacoes: m.citation_count || 0,
        resumo: semHtml(((m.abstracts || [])[0] || {}).value),
        volume: pub.journal_volume || "",
        numero: pub.journal_issue || "",
        paginas: pub.page_start ? `${pub.page_start}${pub.page_end ? "-" + pub.page_end : ""}` : "",
      };
    },
  };

  /* ---------- PubMed (duas consultas: os códigos e depois os dados) ---------- */

  const IDIOMA_PUBMED = { pt: "portuguese", en: "english", es: "spanish", fr: "french", de: "german", it: "italian" };
  const pubmed = {
    valor: "pubmed",
    rotulo: "PubMed",
    dica: "biomedicina e saúde",
    max: 100, // o serviço limita o número de pedidos por segundo
    suporte: ["idioma", "oa", "ord"],
    ignorados(p) {
      const l = [];
      if (p.area) l.push("área");
      if (p.br) l.push("instituição no Brasil");
      if (p.tipo && p.tipo !== "artigo" && p.tipo !== "revisao") l.push("tipo");
      if (p.lic) l.push("licença");
      if (p.ord === "citacoes" || p.ord === "antigos") l.push("ordenação");
      return l.concat(semCampo(p, ["aut", "tit", "pub", "issn"]));
    },
    url(p, base) {
      if (p.tipo && p.tipo !== "artigo" && p.tipo !== "revisao") return null;
      const cl = composto(p, {
        aut: (v) => `${frase(v)}[Author]`,
        tit: (v) => palavras(v).map((w) => `${w}[Title]`).join(" AND "),
        pub: (v) => `${frase(v)}[Journal]`,
        issn: (v) => `${limpo(v)}[ISSN]`,
      });
      if (p.idioma && IDIOMA_PUBMED[p.idioma]) cl.push(`${IDIOMA_PUBMED[p.idioma]}[lang]`);
      if (p.oa) cl.push("free full text[filter]");
      if (p.tipo === "revisao") cl.push("review[pt]");
      const partes = ["db=pubmed", "retmode=json", `term=${enc(cl.join(" AND "))}`, `retmax=${POR_PAGINA}`, `retstart=${(p.pag - 1) * POR_PAGINA}`,
        `sort=${p.ord === "recentes" ? "pub_date" : "relevance"}`];
      if (p.de || p.ate) partes.push("datetype=pdat", `mindate=${p.de || 1000}`, `maxdate=${p.ate || 3000}`);
      return `${base.replace(/\/$/, "")}/entrez/eutils/esearch.fcgi?${partes.join("&")}`;
    },
    async buscar(url, signal) {
      const pedir = async (u) => {
        const r = await fetch(u, { signal });
        if (!r.ok) { const e = new Error("http"); e.status = r.status; throw e; }
        return r.json();
      };
      const lista = ((await pedir(url)) || {}).esearchresult || {};
      const ids = lista.idlist || [];
      if (!ids.length) return { total: Number(lista.count) || 0, registros: [] };
      const d = await pedir(`${url.split("esearch.fcgi")[0]}esummary.fcgi?db=pubmed&retmode=json&id=${ids.join(",")}`);
      return { total: Number(lista.count) || 0, registros: ids.map((i) => d.result && d.result[i]).filter(Boolean) };
    },
    extrair(d) {
      return { total: (d && d.total) || 0, itens: (d && d.registros) || [] };
    },
    normalizar(it) {
      const ids = it.articleids || [];
      const doi = doiLimpo((ids.find((x) => x.idtype === "doi") || {}).value);
      const pmc = (ids.find((x) => x.idtype === "pmc") || {}).value;
      const pagina = it.uid ? `https://pubmed.ncbi.nlm.nih.gov/${it.uid}/` : "";
      return {
        id: it.uid ? `pmid-${it.uid}` : doi,
        titulo: semHtml(it.title).replace(/\.$/, "") || "(sem título)",
        // O PubMed informa "Sobrenome Iniciais".
        autores: (it.authors || []).map((a) => {
          const m = /^(.*)\s([A-Z]{1,4})$/.exec(a.name || "");
          return m ? { nome: `${m[2]} ${m[1]}`, dado: m[2], sobrenome: m[1] } : a.name ? { nome: a.name, entidade: true } : null;
        }).filter(Boolean),
        fonte: it.fulljournalname || it.source || "",
        ano: ano(it.pubdate),
        tipo: "Artigo",
        idioma: (it.lang || [])[0] || "",
        doi,
        url: doi ? `https://doi.org/${doi}` : pagina,
        urlPagina: pagina,
        urlAberta: pmc ? `https://pmc.ncbi.nlm.nih.gov/articles/${pmc}/` : "",
        pdf: "",
        aberto: !!pmc,
        citacoes: 0,
        resumo: "",
        volume: it.volume || "",
        numero: it.issue || "",
        paginas: it.pages || "",
      };
    },
  };

  /* ---------- PLOS (periódicos de acesso aberto da Public Library of Science) ---------- */

  const plos = {
    valor: "plos",
    rotulo: "PLOS",
    dica: "periódicos abertos de ciências",
    max: 1000,
    suporte: ["oa", "ord"],
    ignorados(p) {
      const l = [];
      if (p.idioma) l.push("idioma");
      if (p.area) l.push("área");
      if (p.br) l.push("instituição no Brasil");
      if (p.lic) l.push("licença");
      if (p.ord === "citacoes") l.push("ordenação");
      return l.concat(semCampo(p, ["aut", "tit", "pub"]));
    },
    url(p, base) {
      if (p.tipo && p.tipo !== "artigo") return null;
      const cl = composto(p, { aut: (v) => `author:${frase(v)}`, tit: (v) => `title:${palavrasE(v)}`, pub: (v) => `journal:${frase(v)}` });
      const partes = [`q=${enc(cl.join(" AND "))}`, "wt=json", `rows=${POR_PAGINA}`, `start=${(p.pag - 1) * POR_PAGINA}`, "fq=doc_type:full",
        "fl=id,title_display,author_display,journal,publication_date,abstract,volume,issue"];
      if (p.de || p.ate) partes.push(`fq=${enc(`publication_date:${faixa(p, "*", (a, lado) => (lado === "de" ? `${a}-01-01T00:00:00Z` : `${a}-12-31T23:59:59Z`))}`)}`);
      const ordem = { recentes: "publication_date desc", antigos: "publication_date asc" }[p.ord];
      if (ordem) partes.push(`sort=${enc(ordem)}`);
      return `${base.replace(/\/$/, "")}/search?${partes.join("&")}`;
    },
    extrair(d) {
      const r = (d && d.response) || {};
      return { total: r.numFound || 0, itens: r.docs || [] };
    },
    normalizar(it) {
      const doi = doiLimpo(it.id);
      const url = doi ? `https://doi.org/${doi}` : "";
      return {
        id: it.id,
        titulo: semHtml(it.title_display) || "(sem título)",
        autores: (it.author_display || []).map((n) => ({ nome: String(n).trim() })).filter((a) => a.nome),
        fonte: it.journal || "",
        ano: ano(it.publication_date),
        tipo: "Artigo",
        idioma: "en",
        doi,
        url,
        urlPagina: url,
        urlAberta: url,
        pdf: "",
        aberto: true,
        citacoes: 0,
        resumo: semHtml(primeiro(it.abstract)),
        volume: it.volume || "",
        numero: it.issue || "",
        paginas: "",
      };
    },
  };

  /* ---------- ERIC (educação) ---------- */

  const eric = {
    valor: "eric",
    rotulo: "ERIC",
    dica: "pesquisa em educação",
    max: 1000,
    suporte: [],
    ignorados(p) {
      const l = [];
      if (p.idioma) l.push("idioma");
      if (p.area) l.push("área");
      if (p.oa) l.push("acesso aberto");
      if (p.br) l.push("instituição no Brasil");
      if (p.tipo) l.push("tipo");
      if (p.lic) l.push("licença");
      if (p.ord !== "relevancia") l.push("ordenação");
      return l.concat(semCampo(p, ["aut", "tit", "pub"]));
    },
    url(p, base) {
      const cl = composto(p, { aut: (v) => `author:${frase(v)}`, tit: (v) => `title:${palavrasE(v)}`, pub: (v) => `source:${frase(v)}` });
      if (p.de || p.ate) cl.push(`publicationdateyear:[${p.de || 1000} TO ${p.ate || 2100}]`);
      const campos = "id,title,author,source,publicationdateyear,description,publicationtype,language,url,peerreviewed,e_fulltextauth";
      return `${base.replace(/\/$/, "")}/eric/?search=${enc(cl.join(" AND "))}&format=json&rows=${POR_PAGINA}&start=${(p.pag - 1) * POR_PAGINA}&fields=${campos}`;
    },
    extrair(d) {
      const r = (d && d.response) || {};
      return { total: r.numFound || 0, itens: r.docs || [] };
    },
    normalizar(it) {
      const pagina = it.id ? `https://eric.ed.gov/?id=${enc(it.id)}` : "";
      const pdf = it.id && Number(it.e_fulltextauth) === 1 ? `https://files.eric.ed.gov/fulltext/${enc(it.id)}.pdf` : "";
      return {
        id: it.id,
        titulo: semHtml(it.title) || "(sem título)",
        autores: autores(it.author),
        fonte: it.source || "",
        ano: ano(it.publicationdateyear),
        tipo: (it.publicationtype || []).some((t) => /journal/i.test(t)) ? "Artigo" : "",
        idioma: (it.language || [])[0] === "English" ? "en" : "",
        doi: "",
        url: seguro(it.url) || pagina,
        urlPagina: pagina,
        urlAberta: pdf,
        pdf,
        aberto: !!pdf,
        citacoes: 0,
        resumo: semHtml(it.description),
      };
    },
  };

  /* ---------- CiNii Research (produção japonesa e internacional) ---------- */

  const cinii = {
    valor: "cinii",
    rotulo: "CiNii",
    dica: "produção japonesa, todas as áreas",
    max: 1000,
    suporte: [],
    ignorados(p) {
      const l = [];
      if (p.idioma) l.push("idioma");
      if (p.area) l.push("área");
      if (p.oa) l.push("acesso aberto");
      if (p.br) l.push("instituição no Brasil");
      if (p.tipo) l.push("tipo");
      if (p.lic) l.push("licença");
      if (p.ord !== "relevancia") l.push("ordenação");
      return l.concat(semCampo(p, []));
    },
    url(p, base) {
      if (!p.q) return null;
      const partes = [`q=${enc(p.q)}`, "format=json", `count=${POR_PAGINA}`, `start=${(p.pag - 1) * POR_PAGINA + 1}`];
      if (p.de) partes.push(`from=${p.de}`);
      if (p.ate) partes.push(`until=${p.ate}`);
      return `${base.replace(/\/$/, "")}/opensearch/all?${partes.join("&")}`;
    },
    extrair(d) {
      return { total: Number(d && d["opensearch:totalResults"]) || 0, itens: (d && d.items) || [] };
    },
    normalizar(it) {
      const pagina = seguro((it.link && it.link["@id"]) || it["@id"]);
      const d = [].concat(it["dc:identifier"] || []).find((x) => x && x["@type"] === "cir:DOI");
      const doi = doiLimpo(d && d["@value"]);
      const ini = it["prism:startingPage"], fim = it["prism:endingPage"];
      return {
        id: it["@id"] || doi,
        titulo: semHtml(it.title) || "(sem título)",
        autores: [].concat(it["dc:creator"] || []).map((n) => autorVirgula(n)).filter(Boolean),
        fonte: it["prism:publicationName"] || it["dc:publisher"] || "",
        ano: ano(it["prism:publicationDate"] || it["dc:date"]),
        tipo: it["dc:type"] === "Article" ? "Artigo" : it["dc:type"] === "Book" ? "Livro" : "",
        idioma: "",
        doi,
        url: doi ? `https://doi.org/${doi}` : pagina,
        urlPagina: pagina,
        urlAberta: "",
        pdf: "",
        aberto: false,
        citacoes: 0,
        resumo: semHtml(it.description),
        volume: it["prism:volume"] || "",
        numero: it["prism:number"] || "",
        paginas: ini ? `${ini}${fim ? "-" + fim : ""}` : "",
      };
    },
  };

  /* ---------- Wikisource em português (textos integrais: fontes primárias) ---------- */

  const wikisource = {
    valor: "wikisource",
    rotulo: "Wikisource",
    dica: "textos integrais em português",
    max: 500,
    suporte: [],
    ignorados(p) {
      const l = [];
      if (p.de || p.ate) l.push("ano");
      if (p.idioma && p.idioma !== "pt") l.push("idioma");
      if (p.area) l.push("área");
      if (p.br) l.push("instituição no Brasil");
      if (p.tipo) l.push("tipo");
      if (p.lic) l.push("licença");
      if (p.ord !== "relevancia") l.push("ordenação");
      return l.concat(semCampo(p, ["tit"]));
    },
    url(p, base) {
      const cl = [p.q, p.tit ? `intitle:${frase(p.tit)}` : ""].filter(Boolean);
      if (!cl.length) return null;
      return `${base.replace(/\/$/, "")}/w/api.php?action=query&list=search&format=json&origin=*&srsearch=${enc(cl.join(" "))}&srlimit=${POR_PAGINA}&sroffset=${(p.pag - 1) * POR_PAGINA}`;
    },
    extrair(d) {
      const q = (d && d.query) || {};
      return { total: (q.searchinfo && q.searchinfo.totalhits) || 0, itens: q.search || [] };
    },
    normalizar(it) {
      const url = it.title ? `https://pt.wikisource.org/wiki/${enc(it.title.replace(/ /g, "_"))}` : "";
      return {
        id: it.pageid ? `ws-${it.pageid}` : url,
        titulo: it.title || "(sem título)",
        autores: [],
        fonte: "Wikisource",
        ano: null,
        tipo: "Texto integral",
        idioma: "pt",
        doi: "",
        url,
        urlPagina: url,
        urlAberta: url,
        pdf: "",
        aberto: true,
        citacoes: 0,
        resumo: semHtml(it.snippet),
      };
    },
  };

  /* ---------- conjunto ---------- */

  /* ---------- Scopus (Elsevier): só com a chave de API do próprio usuário ---------- */

  const TIPO_SCOPUS = { artigo: "ar", revisao: "re", livro: "bk", capitulo: "ch", conferencia: "cp" };

  const scopus = {
    valor: "scopus",
    rotulo: "Scopus",
    dica: "exige sua chave da Elsevier",
    max: 5000,
    precisaChave: true,
    suporte: ["idioma", "oa", "ord"],
    ignorados(p) {
      const l = [];
      if (p.area) l.push("área");
      if (p.br) l.push("instituição no Brasil");
      if (p.lic) l.push("licença");
      if (p.tipo && !TIPO_SCOPUS[p.tipo]) l.push("tipo");
      return l.concat(semCampo(p, ["aut", "tit", "pub", "issn", "kw", "orcid"]));
    },
    url(p, base) {
      if (p.tipo && !TIPO_SCOPUS[p.tipo]) return null;
      const texto = (v) => palavras(v).join(" AND ");
      const cl = [];
      if (p.q) cl.push(`TITLE-ABS-KEY(${p.q})`);
      if (p.kw) {
        const op = p.kwop === "OR" ? " OR " : " AND ";
        cl.push(`(${itensLista(p.kw).map((t) => `KEY(${frase(t)})`).join(op)})`);
      }
      if (p.aut) cl.push(`AUTH(${texto(p.aut)})`);
      if (p.tit) cl.push(`TITLE(${texto(p.tit)})`);
      if (p.pub) cl.push(`SRCTITLE(${texto(p.pub)})`);
      if (p.issn) cl.push(`ISSN(${limpo(p.issn)})`);
      if (p.orcid) cl.push(`ORCID(${limpo(p.orcid)})`);
      if (p.tipo) cl.push(`DOCTYPE(${TIPO_SCOPUS[p.tipo]})`);
      if (p.idioma && NOME_IDIOMA[p.idioma]) cl.push(`LANGUAGE(${NOME_IDIOMA[p.idioma]})`);
      if (p.oa) cl.push("OPENACCESS(1)");
      if (!cl.length) return null;
      const ordem = { citacoes: "-citedby-count", recentes: "-coverDate", antigos: "+coverDate" }[p.ord] || "relevancy";
      const partes = [`query=${enc(cl.join(" AND "))}`, `count=${POR_PAGINA}`, `start=${(p.pag - 1) * POR_PAGINA}`, `sort=${enc(ordem)}`];
      if (p.de || p.ate) partes.push(`date=${p.de || 1788}-${p.ate || new Date().getFullYear() + 1}`);
      // A chave vai como parâmetro para o navegador não precisar de consulta prévia (CORS).
      partes.push("httpAccept=application%2Fjson", `apiKey=${enc(p.chaveScopus || "")}`);
      return `${base.replace(/\/$/, "")}/content/search/scopus?${partes.join("&")}`;
    },
    extrair(d) {
      const r = (d && d["search-results"]) || {};
      const itens = (r.entry || []).filter((e) => e && !e.error);
      return { total: Number(r["opensearch:totalResults"]) || 0, itens };
    },
    normalizar(it) {
      const doi = doiLimpo(it["prism:doi"]);
      const pagina = seguro(((it.link || []).find((l) => l["@ref"] === "scopus") || {})["@href"]);
      const nome = String(it["dc:creator"] || "").trim();
      // A visão básica do Scopus traz só o primeiro autor, como "Sobrenome I.".
      const m = /^(.+?),?\s+((?:\p{Lu}\.[-\s]?)+)$/u.exec(nome);
      const autor = m ? { nome: `${m[2].trim()} ${m[1]}`, dado: m[2].trim(), sobrenome: m[1] } : nome ? { nome } : null;
      const sub = it.subtypeDescription || "";
      const tipos = { Article: "Artigo", Review: "Revisão", Book: "Livro", "Book Chapter": "Capítulo", "Conference Paper": "Trabalho em evento" };
      return {
        id: it["dc:identifier"] || doi,
        titulo: semHtml(it["dc:title"]) || "(sem título)",
        autores: autor ? [autor] : [],
        fonte: it["prism:publicationName"] || "",
        ano: ano(it["prism:coverDate"]),
        tipo: tipos[sub] || sub,
        idioma: "",
        doi,
        url: doi ? `https://doi.org/${doi}` : pagina,
        urlPagina: pagina,
        urlAberta: "",
        pdf: "",
        aberto: it.openaccessFlag === true || it.openaccess === "1",
        citacoes: Number(it["citedby-count"]) || 0,
        resumo: semHtml(it["dc:description"]),
        volume: it["prism:volume"] || "",
        numero: it["prism:issueIdentifier"] || "",
        paginas: it["prism:pageRange"] || "",
      };
    },
  };

  const FONTES_EXTRAS = [bdtd, doaj, hal, openaire, europepmc, datacite, zenodo, oasisbr, openlibrary, internetarchive,
    arxiv, figshare, inspire, pubmed, plos, eric, cinii, wikisource, scopus];
  const POR_VALOR = Object.fromEntries(FONTES_EXTRAS.map((f) => [f.valor, f]));

  const api = {
    FONTES_EXTRAS,
    POR_VALOR,
    BASES: {
      bdtd: "https://bdtd.ibict.br",
      doaj: "https://doaj.org",
      hal: "https://api.archives-ouvertes.fr",
      openaire: "https://api.openaire.eu",
      europepmc: "https://www.ebi.ac.uk",
      datacite: "https://api.datacite.org",
      zenodo: "https://zenodo.org",
      oasisbr: "https://oasisbr.ibict.br",
      openlibrary: "https://openlibrary.org",
      internetarchive: "https://archive.org",
      arxiv: "https://api.datacite.org",
      figshare: "https://api.datacite.org",
      inspire: "https://inspirehep.net",
      pubmed: "https://eutils.ncbi.nlm.nih.gov",
      plos: "https://api.plos.org",
      eric: "https://api.ies.ed.gov",
      cinii: "https://cir.nii.ac.jp",
      wikisource: "https://pt.wikisource.org",
      scopus: "https://api.elsevier.com",
    },
    autorVirgula,
    semHtml,
    semCampo, itensLista, rorDe, ehPdf, pdfDe,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else raiz.KPFontes = api;
})(typeof window !== "undefined" ? window : this);
