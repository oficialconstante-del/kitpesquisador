// Testes do formatador de citações, do conversor de referências e do construtor de busca. Rode com: npm test
const assert = require("node:assert/strict");
const Cit = require("../src/js/citacoes.js");
const Conv = require("../src/js/conversor.js");
const Ref = require("../src/js/referencias.js");
const Busca = require("../src/js/busca-booleana.js");

let ok = 0;
function teste(nome, fn) { fn(); ok++; console.log("ok -", nome); }

// ---------- citações (NBR 10520:2023) ----------
const base = { tipo: "direta", tamanho: "auto", posicao: "parenteses", verbo: "afirma", texto: "A história é o estudo do passado.", pagina: "10", autores: "SILVA, Maria da", inst: false, ano: "2020", titulo: "", apud: { ativo: false } };

teste("direta curta: aspas e chamada com página", () => {
  const r = Cit.formatarCitacao(base);
  assert.equal(r.texto, "“A história é o estudo do passado” (Silva, 2020, p. 10).");
  assert.equal(r.longa, false);
});
teste("direta longa passa de 260 caracteres: sem aspas e marcada como longa", () => {
  const r = Cit.formatarCitacao({ ...base, texto: "palavra ".repeat(40) });
  assert.equal(r.longa, true);
  assert.ok(!r.texto.includes("“"));
  assert.ok(r.texto.endsWith("(Silva, 2020, p. 10)."));
});
teste("tamanho manual vence o automático", () => {
  assert.equal(Cit.formatarCitacao({ ...base, tamanho: "longa" }).longa, true);
  assert.equal(Cit.formatarCitacao({ ...base, tamanho: "curta", texto: "x ".repeat(200) }).longa, false);
});
teste("aspas duplas dentro da citação viram simples", () => {
  const r = Cit.formatarCitacao({ ...base, texto: 'Ele disse "sim" ontem.' });
  assert.ok(r.texto.includes("‘sim’"));
});
teste("até três autores com ponto e vírgula; mais de três, et al.", () => {
  assert.equal(Cit.chamada({ nomes: ["Silva", "Souza"], ano: "2020" }, "5"), "(Silva; Souza, 2020, p. 5)");
  assert.equal(Cit.chamada({ nomes: ["A", "B", "C", "D"], ano: "2020" }, ""), "(A et al., 2020)");
});
teste("autores em caixa alta viram só inicial maiúscula e partículas ficam", () => {
  assert.equal(Cit.sobrenomeCitacao("SILVA"), "Silva");
  assert.equal(Cit.sobrenomeCitacao("DE LA CRUZ"), "De la Cruz");
  assert.equal(Cit.sobrenomeCitacao("McDonald"), "McDonald");
});
teste("autoria integrada ao texto", () => {
  const r = Cit.formatarCitacao({ ...base, autores: "Silva, Maria\nSouza, João", posicao: "integrada" });
  assert.equal(r.texto, "Silva e Souza (2020, p. 10) afirma: “A história é o estudo do passado”.");
});
teste("indireta integrada começa com \"Segundo\"", () => {
  const r = Cit.formatarCitacao({ ...base, tipo: "indireta", posicao: "integrada", texto: "A história estuda o passado.", pagina: "" });
  assert.equal(r.texto, "Segundo Silva (2020), a história estuda o passado.");
});
teste("apud: autor original, ano, apud, consultado, ano e página", () => {
  const r = Cit.formatarCitacao({ ...base, tipo: "indireta", apud: { ativo: true, autores: "Abreu, Pedro", ano: "1999" } });
  assert.equal(r.chamada, "(Silva, 2020 apud Abreu, 1999, p. 10)");
  assert.ok(r.avisos.some((a) => a.includes("lista de referências")));
});
teste("sem autor usa a primeira palavra do título com [...]", () => {
  assert.equal(Cit.chamada({ nomes: [], ano: "1990", titulo: "Estatuto da Criança" }, ""), "(Estatuto [...], 1990)");
  assert.equal(Cit.chamada({ nomes: [], ano: "1990", titulo: "O Estatuto da Criança" }, ""), "(O Estatuto [...], 1990)");
});
teste("sem ano usa [s. d.]; direta sem página avisa", () => {
  const r = Cit.formatarCitacao({ ...base, ano: "", pagina: "" });
  assert.ok(r.chamada.includes("[s. d.]"));
  assert.ok(r.avisos.some((a) => a.includes("página")));
});
teste("instituição como autora", () => {
  assert.equal(Cit.chamada({ nomes: Cit.nomesDeLinhas("IBGE", true), ano: "2023" }, "7"), "(IBGE, 2023, p. 7)");
});
teste("localizador: números viram p. e intervalos usam hífen", () => {
  assert.equal(Cit.localizador("10 – 12"), "p. 10-12");
  assert.equal(Cit.localizador("cap. 2"), "cap. 2");
  assert.equal(Cit.localizador(""), "");
});

// ---------- conversor de referências ----------
const BIB = `@article{silva2020,
  author = {Silva, Maria da and Jos{\\'e} Souza},
  title = {A hist{\\'o}ria: um estudo},
  journal = "Revista Brasileira",
  year = 2020, month = jan,
  volume = {12}, number = {3}, pages = {11--30},
  doi = {10.1590/abc.123}, urldate = {2024-05-02}, url = {https://x.org/a}
}
@book{ibge,
  author = {{IBGE}}, title = {Censo 2022}, publisher = {IBGE}, address = {Rio de Janeiro}, year = {2023}
}
@phdthesis{t1, author = {Lima, Ana}, title = {Tese X}, school = {USP}, year = {2019}, type = {Tese (Doutorado em História Social)}}
@comment{ignorado}`;

teste("detecta o formato", () => {
  assert.equal(Conv.detectar(BIB), "bibtex");
  assert.equal(Conv.detectar("TY  - JOUR\nER  - "), "ris");
  assert.equal(Conv.detectar("%0 Book\n%T X"), "endnote");
  assert.equal(Conv.detectar("qualquer coisa"), null);
});
teste("LaTeX: acentos, cedilha e símbolos", () => {
  assert.equal(Conv.deLatex("hist{\\'o}ria"), "história");
  assert.equal(Conv.deLatex("Jos\\'{e} Mu\\~{n}oz"), "José Muñoz");
  assert.equal(Conv.deLatex("a\\c{c}\\~ao"), "ação");
  assert.equal(Conv.deLatex("P\\&D {Brasil}"), "P&D Brasil");
});
teste("BibTeX: lê três entradas e ignora @comment", () => {
  const r = Conv.lerReferencias(BIB);
  assert.equal(r.formato, "bibtex");
  assert.equal(r.itens.length, 3);
});
teste("BibTeX: artigo vira ABNT correta", () => {
  const art = Conv.lerReferencias(BIB).itens[0].ref;
  assert.equal(art.tipo, "artigo");
  assert.equal(art.titulo, "A história");
  assert.equal(art.subtitulo, "um estudo");
  assert.equal(art.paginas, "11-30");
  assert.equal(art.mes, "1");
  assert.equal(art.acesso, "2024-05-02");
  assert.equal(Ref.formatar(art, "abnt").texto, "SILVA, Maria da; SOUZA, José. A história: um estudo. Revista Brasileira, v. 12, n. 3, p. 11-30, jan. 2020. Disponível em: https://x.org/a. DOI: 10.1590/abc.123. Acesso em: 2 maio 2024.");
});
teste("BibTeX: autor entre chaves duplas é instituição; tese lê grau e curso", () => {
  const it = Conv.lerReferencias(BIB).itens;
  assert.equal(it[1].ref.inst, true);
  assert.equal(it[1].ref.autores, "IBGE");
  assert.equal(it[2].ref.tipo, "tese");
  assert.equal(it[2].ref.tese, "Tese|Doutorado");
  assert.equal(it[2].ref.curso, "História Social");
});
teste("BibTeX: concatenação, aspas e @string", () => {
  const r = Conv.lerReferencias('@string{x = "ignorar"}\n@book{k, title = "Parte um " # {e dois}, author = "Souza, Ana", year = 2001, publisher = {Ed}, address = {SP}}');
  assert.equal(r.itens.length, 1);
  assert.equal(r.itens[0].ref.titulo, "Parte um e dois");
});
teste("BibTeX: tipos aproximados geram aviso", () => {
  const r = Conv.lerReferencias("@techreport{k, title = {Relatório}, author = {Ana, B}, year = 2000}");
  assert.equal(r.itens[0].ref.tipo, "livro");
  assert.ok(r.itens[0].avisos.length > 0);
});
teste("entradas sem título são ignoradas e contadas", () => {
  const r = Conv.lerReferencias("@book{a, author = {X, Y}, year = 2000}\n@book{b, title = {Com título}, year = 2001}");
  assert.equal(r.itens.length, 1);
  assert.equal(r.ignorados, 1);
});
teste("RIS: artigo completo", () => {
  const ris = "TY  - JOUR\nAU  - Silva, Maria\nAU  - Souza, João\nTI  - Um título: com subtítulo\nJO  - Revista X\nPY  - 2018\nVL  - 4\nIS  - 2\nSP  - 10\nEP  - 20\nDO  - 10.1/abc\nER  - ";
  const r = Conv.lerReferencias(ris).itens[0].ref;
  assert.equal(r.tipo, "artigo");
  assert.equal(r.autores, "Silva, Maria\nSouza, João");
  assert.equal(r.paginas, "10-20");
  assert.equal(r.subtitulo, "com subtítulo");
  assert.equal(r.periodico, "Revista X");
});
teste("EndNote: livro com organizadores", () => {
  const enw = "%0 Book\n%E Lima, Ana\n%E Souza, Pedro\n%T Um livro\n%D 2015\n%I Editora\n%C São Paulo";
  const r = Conv.lerReferencias(enw).itens[0].ref;
  assert.equal(r.tipo, "livro");
  assert.equal(r.org, true);
  assert.equal(r.autores, "Lima, Ana\nSouza, Pedro");
});
teste("ida e volta: RIS e EndNote exportados pelo gerador são lidos de novo", () => {
  const refs = Conv.lerReferencias(BIB).itens.map((x) => x.ref);
  [Ref.ris, Ref.endnote].forEach((fn) => {
    const volta = Conv.lerReferencias(fn(refs)).itens.map((x) => x.ref);
    assert.equal(volta.length, refs.length);
    volta.forEach((v, i) => {
      ["tipo", "titulo", "subtitulo", "ano", "periodico", "volume", "numero", "paginas", "doi", "instituicao", "editora", "local", "inst"].forEach((k) => {
        assert.equal(String(v[k]), String(refs[i][k]), `${fn.name} ${i} ${k}`);
      });
    });
  });
});
teste("lista convertida sai em ordem alfabética", () => {
  const ord = Conv.ordenar(Conv.lerReferencias(BIB).itens).map((x) => x.ref.titulo);
  assert.deepEqual(ord, ["Censo 2022", "Tese X", "A história"]);
});
teste("mês em texto e em número", () => {
  assert.equal(Conv.mesDeTexto("jan"), 1);
  assert.equal(Conv.mesDeTexto("Dezembro"), 12);
  assert.equal(Conv.mesDeTexto("5"), 5);
  assert.equal(Conv.mesDeTexto("xyz"), 0);
});

// ---------- construtor de busca booleana ----------
const entradaBusca = { conceitos: ["historiografia\nhistória da historiografia", "Brasil\nImpério"], excluir: "Portugal", campo: "TAK", de: "2010", ate: "2020", anoAtual: 2026 };
const porId = (r, id) => r.buscas.find((b) => b.id === id).consulta;

teste("termos: frases entre aspas, sem repetidos e sem linhas vazias", () => {
  const t = Busca.listaTermos('  Brasil \n\nbrasil\n"Império do Brasil"\n história social ');
  assert.deepEqual(t.map((x) => x.texto), ["Brasil", "Império do Brasil", "história social"]);
  assert.deepEqual(t.map((x) => x.frase), [false, true, true]);
});
teste("busca genérica: OR dentro, AND entre conceitos, NOT no fim", () => {
  const r = Busca.construirBuscas(entradaBusca);
  assert.equal(porId(r, "generica"), '(historiografia OR "história da historiografia") AND (Brasil OR Império) NOT Portugal');
});
teste("Scopus: campo, exclusão e anos", () => {
  const r = Busca.construirBuscas(entradaBusca);
  assert.equal(porId(r, "scopus"), 'TITLE-ABS-KEY((historiografia OR "história da historiografia") AND (Brasil OR Império) AND NOT Portugal) AND PUBYEAR > 2009 AND PUBYEAR < 2021');
});
teste("Web of Science: TS e intervalo PY", () => {
  const r = Busca.construirBuscas(entradaBusca);
  assert.equal(porId(r, "wos"), 'TS=((historiografia OR "história da historiografia") AND (Brasil OR Império) NOT Portugal) AND PY=(2010-2020)');
  const so = Busca.construirBuscas({ ...entradaBusca, de: "2015", ate: "" });
  assert.ok(porId(so, "wos").endsWith("PY=(2015-2026)"));
});
teste("PubMed: etiqueta em cada termo e datas", () => {
  const r = Busca.construirBuscas({ ...entradaBusca, campo: "TIAB" });
  assert.equal(porId(r, "pubmed"), '(historiografia[tiab] OR "história da historiografia"[tiab]) AND (Brasil[tiab] OR Império[tiab]) NOT Portugal[tiab] AND (2010:2020[dp])');
});
teste("SciELO: campos ti e ab", () => {
  const r = Busca.construirBuscas({ ...entradaBusca, campo: "TIAB", excluir: "", de: "", ate: "" });
  assert.ok(porId(r, "scielo").startsWith("(ti:("));
  assert.ok(porId(r, "scielo").includes(" OR ab:("));
});
teste("Google Acadêmico: espaço entre conceitos e sinal de menos", () => {
  const r = Busca.construirBuscas(entradaBusca);
  assert.equal(porId(r, "scholar"), '(historiografia OR "história da historiografia") (Brasil OR Império) -Portugal');
  assert.ok(r.buscas.find((b) => b.id === "scholar").url.includes("as_ylo=2010&as_yhi=2020"));
});
teste("um só termo não leva parênteses; blocos vazios são ignorados", () => {
  const r = Busca.construirBuscas({ conceitos: ["", "teoria", "\n"], campo: "ALL" });
  assert.equal(porId(r, "generica"), "teoria");
  assert.equal(porId(r, "scopus"), "ALL(teoria)");
});
teste("sem termos: resultado vazio", () => {
  assert.equal(Busca.construirBuscas({ conceitos: ["", " "] }).vazio, true);
});
teste("curinga dentro de aspas gera aviso", () => {
  const r = Busca.construirBuscas({ conceitos: ["sécul* XIX\nhistor*"] });
  assert.equal(r.avisos.length, 1);
});

console.log(`\n${ok} testes de pesquisa passaram.`);
