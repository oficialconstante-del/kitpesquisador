// Testes da lógica do mapa de referências. Rode com: npm test
const assert = require("node:assert/strict");
const M = require("../src/js/mapa.js");

let ok = 0;
function teste(nome, fn) { fn(); ok++; console.log("ok -", nome); }

const w = (id, extra) => ({
  id: "https://openalex.org/" + id, doi: extra && extra.doi ? "https://doi.org/" + extra.doi : null, title: "Obra " + id,
  publication_year: 2000, cited_by_count: 10, authorships: [{ author: { display_name: "Ana Souza" } }], primary_location: {}, open_access: {},
  type: "article", referenced_works: [], primary_topic: { display_name: "Tópico X", subfield: { display_name: "História" } }, ...extra,
});

teste("entrada: DOI, OpenAlex, Semantic Scholar e título", () => {
  assert.deepEqual(M.interpretarEntrada("https://doi.org/10.1086/228311"), { tipo: "doi", valor: "10.1086/228311" });
  assert.deepEqual(M.interpretarEntrada("https://openalex.org/W2128438887"), { tipo: "openalex", valor: "W2128438887" });
  assert.deepEqual(M.interpretarEntrada("w2128438887"), { tipo: "openalex", valor: "W2128438887" });
  const s2 = "https://www.semanticscholar.org/paper/Titulo/" + "a".repeat(40);
  assert.deepEqual(M.interpretarEntrada(s2), { tipo: "s2", valor: "a".repeat(40) });
  assert.equal(M.interpretarEntrada("  The strength of weak ties ").tipo, "titulo");
  assert.equal(M.interpretarEntrada(""), null);
});

teste("conversão do OpenAlex guarda referências, tópico e área", () => {
  const o = M.obraDeOpenAlex(w("W1", { referenced_works: ["https://openalex.org/W2", "https://openalex.org/W3"] }));
  assert.equal(o.oa, "W1");
  assert.deepEqual(o.refsOA, ["W2", "W3"]);
  assert.equal(o.topico, "Tópico X");
  assert.equal(o.area, "História");
  assert.equal(M.rotuloCurto(o), "Souza, 2000");
});

teste("referência do Crossref sem DOI vira obra de texto, com ano extraído", () => {
  const o = M.obraDeReferenciaCrossref({ key: "r1", unstructured: "BLOCH, Marc. Apologia da história. Rio de Janeiro: Zahar, 2001." });
  assert.equal(o.tituloDoTexto, true);
  assert.equal(o.ano, 2001);
  assert.equal(o.doi, "");
  const d = M.obraDeReferenciaCrossref({ DOI: "10.1/ABC", "article-title": "Um artigo", year: "1999", author: "Silva" });
  assert.equal(d.doi, "10.1/ABC");
  assert.equal(d.tituloDoTexto, false);
  assert.equal(d.ano, 1999);
});

teste("mesclagem por DOI, ID e título; a geração mais próxima prevalece", () => {
  const G = M.novoGrafo();
  const a = M.adicionarObra(G, M.obraDeOpenAlex(w("W1", { doi: "10.1/x", cited_by_count: 5 })), -2);
  const b = M.adicionarObra(G, { titulo: "Obra W1", ano: 2000, doi: "10.1/X", citacoes: 9, bases: ["semantic"], s2: "abc" }, -1);
  assert.equal(a, b);
  const n = G.nos.get(a);
  assert.equal(n.ger, -1);
  assert.equal(n.citacoes, 9);
  assert.deepEqual(n.bases.sort(), ["openalex", "semantic"]);
  const c = M.adicionarObra(G, { titulo: "Um título bem longo para casar", ano: 1990, bases: ["semantic"] }, 1);
  const d = M.adicionarObra(G, { titulo: "Um título, bem longo para casar!", ano: 1990, bases: ["crossref"] }, 1);
  assert.equal(c, d);
  assert.equal(G.nos.size, 2);
});

teste("arestas: referências do OpenAlex e ligações explícitas, sem duplicar", () => {
  const G = M.novoGrafo();
  const s = M.adicionarObra(G, M.obraDeOpenAlex(w("W1", { referenced_works: ["W2", "W3"] })), 0);
  const r2 = M.adicionarObra(G, M.obraDeOpenAlex(w("W2", { referenced_works: ["W3"] })), -1);
  const r3 = M.adicionarObra(G, M.obraDeOpenAlex(w("W3")), -1);
  M.ligar(G, s, r2);
  const e = M.arestas(G).map((x) => x.de + ">" + x.para).sort();
  assert.deepEqual(e, [s + ">" + r2, s + ">" + r3, r2 + ">" + r3].sort());
  const lig = M.ligacoesDe(G, M.arestas(G));
  assert.equal(lig.cita.get(s).size, 2);
  assert.equal(lig.citadaPor.get(r3).size, 2);
});

teste("candidatos da próxima geração: os mais frequentes primeiro", () => {
  const c = M.contarCandidatos([["A", "B", "C"], ["B", "C"], ["C", "C"]], new Set(["A"]));
  assert.deepEqual(c, [{ id: "C", n: 3 }, { id: "B", n: 2 }]);
});

// Duas "escolas": obras 1–6 citam as mesmas fontes R1–R5; obras 7–12 citam S1–S5.
function grafoDuasEscolas() {
  const G = M.novoGrafo();
  const s = M.adicionarObra(G, M.obraDeOpenAlex(w("W100", { referenced_works: ["W1", "W7"] })), 0);
  G.semente = s;
  for (let i = 1; i <= 12; i++) {
    const refs = (i <= 6 ? ["R1", "R2", "R3", "R4", "R5"] : ["S1", "S2", "S3", "S4", "S5"]).map((x) => "W9" + x.charCodeAt(0) + x[1]);
    if (i % 6 !== 1) refs.push(i <= 6 ? "W1" : "W7");
    M.adicionarObra(G, M.obraDeOpenAlex(w("W" + i, { referenced_works: refs, primary_topic: { display_name: i <= 6 ? "Escola A" : "Escola B" } })), i === 1 || i === 7 ? -1 : 1);
  }
  return G;
}

teste("similaridade: acoplamento e cocitação aproximam a mesma escola", () => {
  const G = grafoDuasEscolas();
  const S = M.calcularSimilaridade(G, 5);
  const i = S.idx.get(G.porOA.get("W2")), mesma = S.idx.get(G.porOA.get("W3")), outra = S.idx.get(G.porOA.get("W8"));
  assert.ok((S.adj[i].get(mesma) || 0) > 0);
  assert.ok(!S.adj[i].has(outra));
  assert.ok(S.simSemente[S.idx.get(G.porOA.get("W1"))] > 0);
});

teste("agrupar por relação separa as duas escolas e nomeia pelo tópico", () => {
  const G = grafoDuasEscolas();
  const S = M.calcularSimilaridade(G, 5);
  const { grupoDe, grupos } = M.agrupar(G, S, "relacao");
  const g = (id) => grupoDe.get(G.porOA.get(id));
  assert.equal(g("W2"), g("W5"));
  assert.equal(g("W8"), g("W12"));
  assert.notEqual(g("W2"), g("W8"));
  const nomes = grupos.map((x) => x.nome);
  assert.ok(nomes.includes("Escola A") && nomes.includes("Escola B"));
});

teste("outros agrupamentos: geração, vínculo, década, área", () => {
  const G = grafoDuasEscolas();
  const S = M.calcularSimilaridade(G, 5);
  const ger = M.agrupar(G, S, "geracao");
  assert.deepEqual(ger.grupos.map((x) => x.nome), ["Citada pela obra central", "Obra central", "Cita a obra central"]);
  const v = M.agrupar(G, S, "vinculo");
  assert.ok(v.grupos.some((x) => x.nome === "Citada pela obra central" && x.n === 2));
  const d = M.agrupar(G, S, "decada");
  assert.equal(d.grupos[0].nome, "Década de 2000");
  const a = M.agrupar(G, S, "area");
  assert.deepEqual(a.grupos.map((x) => x.nome).sort(), ["História", "Sem área informada"]);
});

teste("comunidades separam dois cliques ligados por uma ponte", () => {
  const adj = Array.from({ length: 8 }, () => new Map());
  const lig = (a, b, x) => { adj[a].set(b, x); adj[b].set(a, x); };
  for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) { lig(a, b, 1); lig(a + 4, b + 4, 1); }
  lig(3, 4, 0.1);
  const c = M.comunidades(adj);
  assert.equal(c[0], c[3]);
  assert.equal(c[4], c[7]);
  assert.notEqual(c[0], c[4]);
});

teste("disposições: linha do tempo, gerações e simulação estável", () => {
  const G = grafoDuasEscolas();
  const S = M.calcularSimilaridade(G, 5);
  const nos = S.nos;
  nos.forEach((n, i) => { n.ano = 1990 + i; n.citacoes = i * 10; });
  const t = M.layoutTempo(nos, 1000, 500);
  const p0 = t.pos.get(nos[0].chave), p12 = t.pos.get(nos[12].chave);
  assert.ok(p12.x > p0.x);
  assert.ok(p12.y < p0.y);
  const AG = M.agrupar(G, S, "relacao");
  const g = M.layoutGeracoes(nos, AG.grupoDe);
  assert.deepEqual(g.colunas, [-1, 0, 1]);
  assert.ok(g.pos.get(G.porOA.get("W1")).x < 0 && g.pos.get(G.porOA.get("W2")).x > 0);
  const lig = []; S.adj.forEach((m, i) => { for (const [j, x] of m) if (i < j) lig.push([i, j, x]); });
  const sim = M.criarSimulacao(nos, lig, AG.grupoDe, G.semente);
  for (let k = 0; k < 250; k++) sim.passo();
  for (let i = 0; i < nos.length; i++) assert.ok(Number.isFinite(sim.x[i]) && Number.isFinite(sim.y[i]));
  const s = S.idx.get(G.semente);
  assert.equal(sim.x[s], 0);
  // obras da mesma escola terminam mais perto entre si que de outra escola
  const pos = (id) => { const i = S.idx.get(G.porOA.get(id)); return [sim.x[i], sim.y[i]]; };
  const dist = (a, b) => Math.hypot(pos(a)[0] - pos(b)[0], pos(a)[1] - pos(b)[1]);
  assert.ok(dist("W2", "W3") < dist("W2", "W9"));
});

teste("URLs das bases", () => {
  const u = M.urlOA("https://api.openalex.org/", { filter: "openalex:W1|W2", "per-page": "50" }, "", "a@b.com");
  assert.equal(u, "https://api.openalex.org/works?filter=openalex:W1|W2&per-page=50&mailto=a%40b.com");
  assert.equal(M.urlS2Lista("https://api.semanticscholar.org", "DOI:10.1/x", "references").split("?")[0], "https://api.semanticscholar.org/graph/v1/paper/DOI:10.1/x/references");
  assert.equal(M.urlCrossrefObra("https://api.crossref.org", "10.1/a b", ""), "https://api.crossref.org/works/10.1/a%20b");
});

teste("CSV com cabeçalho, aspas e geração", () => {
  const G = grafoDuasEscolas();
  const lig = M.ligacoesDe(G, M.arestas(G));
  const n = G.nos.get(G.semente);
  n.titulo = 'Título, com "aspas"';
  const csv = M.tabelaCsv([n], () => "Grupo", lig);
  assert.ok(csv.startsWith(String.fromCharCode(0xfeff) + "geracao,titulo"));
  assert.ok(csv.includes('Central,"Título, com ""aspas"""'));
});

teste("limite por geração tira as menos citadas e limpa os índices", () => {
  const G = M.novoGrafo();
  const s = M.adicionarObra(G, M.obraDeOpenAlex(w("W1")), 0);
  for (let i = 2; i <= 6; i++) M.ligar(G, M.adicionarObra(G, M.obraDeOpenAlex(w("W" + i, { cited_by_count: i })), 1), s);
  assert.equal(M.limitarGeracao(G, 1, 3), 2);
  assert.equal(G.nos.size, 4);
  assert.ok(!G.porOA.has("W2") && G.porOA.has("W6"));
  assert.equal(M.arestas(G).length, 3);
});

teste("limpeza: tags, entidades, ISBN no autor, caixa alta e capítulo genérico", () => {
  assert.equal(M.limparTexto("<i>Homo</i> &amp; <sup>2</sup> sapiens &mdash; uma hist&oacute;ria &#233;pica"), "Homo & 2 sapiens — uma história épica");
  assert.equal(M.limparTexto("Fome &amp;amp; guerra &lt;em&gt;antiga&lt;/em&gt;"), "Fome & guerra antiga");
  assert.equal(M.limparAutor("9780190630027; Stephen C. Russell"), "Stephen C. Russell");
  assert.equal(M.limparAutor("978-0-19-063002-7, Ana Souza"), "Ana Souza");
  assert.equal(M.limparAutor("Ana Souza"), "Ana Souza");
  assert.equal(M.corrigirCaixaAlta("THE WORSHIP OF YHWH IN THE IRON AGE II"), "The worship of YHWH in the iron age II");
  assert.equal(M.corrigirCaixaAlta("A HISTÓRIA DO BRASIL: COLÔNIA E IMPÉRIO"), "A história do brasil: Colônia e império");
  assert.equal(M.corrigirCaixaAlta("CURTO TÍTULO"), "CURTO TÍTULO");
  assert.equal(M.corrigirCaixaAlta("Already Mixed Case Title"), "Already Mixed Case Title");
  assert.equal(M.tituloComContexto("Conclusion", "Cognitive Science and Ancient Israelite Religion"), "Conclusion (Cognitive Science and Ancient Israelite Religion)");
  assert.equal(M.tituloComContexto("Introdução", ""), "Introdução");
  assert.equal(M.tituloComContexto("Conclusion and outlook", "Livro"), "Conclusion and outlook");
  const o = M.sanear({ titulo: "Conclusion", fonte: "<i>Cognitive Science</i> &amp; Religion", autores: [{ nome: "9780190630027; Stephen C. Russell" }] });
  assert.equal(o.titulo, "Conclusion (Cognitive Science & Religion)");
  assert.equal(o.autores[0].nome, "Stephen C. Russell");
  assert.deepEqual(M.sanear(o), o);
});

teste("plural de citações e de obras", () => {
  assert.equal(M.plural(1, "citação", "citações"), "1 citação");
  assert.equal(M.plural(0, "citação", "citações"), "0 citações");
  assert.equal(M.plural(1234, "obra", "obras"), "1.234 obras");
});

teste("caminho de citações até a obra central", () => {
  const G = M.novoGrafo();
  const s = M.adicionarObra(G, M.obraDeOpenAlex(w("W1", { referenced_works: ["W2"] })), 0);
  G.semente = s;
  const b = M.adicionarObra(G, M.obraDeOpenAlex(w("W2", { referenced_works: ["W3"] })), -1);
  const c = M.adicionarObra(G, M.obraDeOpenAlex(w("W3")), -2);
  const isolada = M.adicionarObra(G, M.obraDeOpenAlex(w("W9")), 2);
  const pai = M.caminhosAteSemente(s, M.ligacoesDe(G, M.arestas(G)));
  assert.deepEqual(M.caminhoAte(pai, c), [c, b, s]);
  assert.deepEqual(M.caminhoAte(pai, isolada), []);
});

teste("similaridade semântica (SPECTER2) aproxima obras sem citações em comum", () => {
  const G = M.novoGrafo();
  const a = M.adicionarObra(G, { titulo: "Obra semântica A longa", bases: ["semantic"] }, 1);
  const b = M.adicionarObra(G, { titulo: "Obra semântica B longa", bases: ["semantic"] }, 1);
  const c = M.adicionarObra(G, { titulo: "Obra semântica C longa", bases: ["semantic"] }, 1);
  const v = new Map([[a, M.normalizarVetor([1, 0.1, 0])], [b, M.normalizarVetor([0.95, 0.12, 0.02])], [c, M.normalizarVetor([0, 0, 1])]]);
  assert.ok(Math.abs(M.cosseno(v.get(a), v.get(a)) - 1) < 1e-6);
  assert.equal(M.normalizarVetor([]), null);
  const S = M.calcularSimilaridade(G, 5, v);
  const i = S.idx.get(a), j = S.idx.get(b), k = S.idx.get(c);
  assert.ok(S.adj[i].get(j) > 0);
  assert.ok(!S.adj[i].has(k));
  assert.equal(S.sem.length, 1);
  assert.ok(M.calcularSimilaridade(G, 5).sem.length === 0);
});

teste("nível 1: TF-IDF multilíngue e tópicos do OpenAlex aproximam obras do mesmo tema", () => {
  assert.deepEqual(M.tokenizar("As Religiões da Mesopotâmia e la historia de los reyes: the Kings"), ["religioe", "mesopotamia", "historia", "reye", "king"]);
  const nos = [
    { chave: "a", titulo: "Divinização de reis na Mesopotâmia antiga", resumo: "Naram-Sin e a divinização do rei acadiano." },
    { chave: "b", titulo: "The deification of Mesopotamian kings: Naram-Sin", resumo: "Naram-Sin divinização acadiano." },
    { chave: "c", titulo: "Redes sociais e mercado de trabalho", resumo: "Laços fracos e emprego." },
    { chave: "d", titulo: "Laços fracos no mercado de trabalho brasileiro", resumo: "Redes sociais e emprego." },
  ];
  const sim = M.similaridadeNivel1(nos);
  const v = (i, j) => sim.get(i * 4 + j) || 0;
  assert.ok(v(0, 1) > 0.1 && v(2, 3) > 0.5);
  assert.equal(v(0, 2), 0);
  // com tópicos do OpenAlex: metade tópicos, metade texto
  const t = (id) => ({ topicosOA: [{ id, score: 0.9, sub: "S1", campo: "F1" }] });
  const comTopicos = [{ chave: "x", titulo: "Alpha beta gamma", ...t("T1") }, { chave: "y", titulo: "Delta epsilon zeta", ...t("T1") }, { chave: "z", titulo: "Eta theta iota", ...t("T9") }, { chave: "w", titulo: "Kappa", ...t("T9") }];
  const s2 = M.similaridadeNivel1(comTopicos);
  assert.ok((s2.get(0 * 4 + 1) || 0) > (s2.get(0 * 4 + 2) || 0));
  assert.ok(M.vetorTaxonomia({ topico: "Ancient Near East", area: "History" }).size === 2);
});

teste("cascata: SPECTER2 prevalece sobre o nível 1 no mesmo par", () => {
  const G = M.novoGrafo();
  const a = M.adicionarObra(G, { titulo: "Divinização de reis na Mesopotâmia antiga", bases: ["semantic"] }, 1);
  const b = M.adicionarObra(G, { titulo: "Divinização dos reis acadianos na Mesopotâmia", bases: ["semantic"] }, 1);
  const c = M.adicionarObra(G, { titulo: "Laços fracos no mercado de trabalho", bases: ["semantic"] }, 1);
  M.adicionarObra(G, { titulo: "Laços fortes e redes de emprego", bases: ["semantic"] }, 1);
  const so1 = M.calcularSimilaridade(G, 5);
  assert.ok(so1.sem.some((x) => x[3] === "n1"));
  const v = new Map([[a, M.normalizarVetor([1, 0, 0])], [b, M.normalizarVetor([0.99, 0.1, 0])], [c, M.normalizarVetor([0, 1, 0])]]);
  const S = M.calcularSimilaridade(G, 5, { specter: v });
  const i = S.idx.get(a), j = S.idx.get(b);
  const par = S.sem.filter((x) => x[0] === Math.min(i, j) && x[1] === Math.max(i, j));
  assert.equal(par.length, 1);
  assert.equal(par[0][3], "specter");
});

teste("limpeza: barras de BibTeX/LaTeX e rótulos genéricos de livro", () => {
  assert.equal(M.limparTexto("Religião\\ões"), "Religião/ões");
  assert.equal(M.limparTexto("Educa\\c{c}\\~{a}o e Hist{\\'o}ria \\& mem\\'oria"), "Educação e História & memória");
  assert.ok(M.ehGenerico("All Book") && M.ehGenerico("Table of Contents") && M.ehGenerico("Front Matter"));
  assert.equal(M.tituloComContexto("Front Matter", "Cognitive Science and Ancient Israelite Religion"), "Front Matter (Cognitive Science and Ancient Israelite Religion)");
  const G = M.novoGrafo();
  assert.equal(M.adicionarObra(G, { titulo: "All Book", bases: ["crossref"] }, -1), "");
  assert.equal(G.nos.size, 0);
  assert.ok(M.adicionarObra(G, { titulo: "All Book", fonte: "Livro X", bases: ["crossref"] }, -1));
});

console.log("\n" + ok + " testes do mapa passaram.");
