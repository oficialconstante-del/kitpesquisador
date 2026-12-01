// Testes do núcleo das Ferramentas PDF, com a mesma pdf-lib usada no site. Rode com: npm test
const assert = require("node:assert/strict");
const L = require("pdf-lib");
const N = require("../src/js/pdf-nucleo.js");

let ok = 0;
async function teste(nome, fn) { await fn(); ok++; console.log("ok -", nome); }

async function pdfDe(n, tam = [300, 400]) {
  const d = await L.PDFDocument.create();
  for (let i = 0; i < n; i++) d.addPage(tam);
  return d.save();
}
const paginas = async (b) => (await L.PDFDocument.load(b)).getPageCount();
// PNG 1x1 válido
const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));

(async () => {
  await teste("intervalos: listas, faixas abertas, ordem e repetição", () => {
    assert.deepEqual(N.intervalos("1-3, 5, 8-", 9).paginas, [0, 1, 2, 4, 7, 8]);
    assert.deepEqual(N.intervalos("3, 1, 3", 5).paginas, [2, 0]);
    assert.deepEqual(N.intervalos("-2", 5).paginas, [0, 1]);
    assert.deepEqual(N.intervalos("2–3", 5).paginas, [1, 2]);
  });
  await teste("intervalos: erros claros", () => {
    assert.ok(N.intervalos("", 5).erro);
    assert.ok(N.intervalos("6", 5).erro.includes("5 página"));
    assert.ok(N.intervalos("4-2", 5).erro.includes("invertido"));
    assert.ok(N.intervalos("a", 5).erro.includes("inválido"));
    assert.ok(N.intervalos("0", 5).erro);
  });
  await teste("grupos para dividir", () => {
    assert.deepEqual(N.gruposDeN(2, 5).grupos, [[0, 1], [2, 3], [4]]);
    assert.ok(N.gruposDeN(0, 5).erro);
    assert.deepEqual(N.gruposPorTexto("1-2, 4-", 5).grupos, [[0, 1], [3, 4]]);
    assert.ok(N.gruposPorTexto("1-9", 5).erro);
  });
  await teste("juntar soma as páginas na ordem dada", async () => {
    const a = await pdfDe(2, [100, 100]), b = await pdfDe(3, [200, 300]);
    const j = await L.PDFDocument.load(await N.juntar(L, [a, b]));
    assert.equal(j.getPageCount(), 5);
    assert.deepEqual(j.getPage(0).getSize(), { width: 100, height: 100 });
    assert.deepEqual(j.getPage(4).getSize(), { width: 200, height: 300 });
  });
  await teste("extrair e remover", async () => {
    const d = await pdfDe(5);
    assert.equal(await paginas(await N.extrair(L, d, [4, 0])), 2);
    assert.equal(await paginas(await N.remover(L, d, [0, 1])), 3);
    await assert.rejects(() => N.remover(L, d, [0, 1, 2, 3, 4]), /todas as páginas/);
  });
  await teste("rodar todas ou só algumas páginas", async () => {
    const d = await pdfDe(3);
    const r = await L.PDFDocument.load(await N.rodar(L, d, 90, [1]));
    assert.deepEqual(r.getPages().map((p) => p.getRotation().angle), [0, 90, 0]);
    const t = await L.PDFDocument.load(await N.rodar(L, await N.rodar(L, d, 270), -90));
    assert.deepEqual(t.getPages().map((p) => p.getRotation().angle), [180, 180, 180]);
  });
  await teste("organizar: reordena, gira e descarta", async () => {
    const d = await L.PDFDocument.create();
    [[100, 100], [200, 200], [300, 300]].forEach((t) => d.addPage(t));
    const o = await L.PDFDocument.load(await N.organizar(L, await d.save(), [{ origem: 2, rot: 90 }, { origem: 0, rot: 0 }]));
    assert.equal(o.getPageCount(), 2);
    assert.equal(o.getPage(0).getSize().width, 300);
    assert.equal(o.getPage(0).getRotation().angle, 90);
    await assert.rejects(() => N.organizar(L, new Uint8Array(), []), /ao menos uma/);
  });
  await teste("numerar e marca d'água geram conteúdo novo e mantêm as páginas", async () => {
    const d = await pdfDe(3);
    for (const f of ["numero", "pagina", "de", "pagina-de"]) {
      const n = await N.numerar(L, d, { posicao: "topo-direita", inicio: 1, formato: f, tamanho: 11, primeira: 2 });
      assert.equal(await paginas(n), 3);
      assert.ok(n.length > d.length);
    }
    const m = await N.marcaDagua(L, d, { texto: "CONFIDENCIAL – rascunho", tamanho: 40, opacidade: 0.3, angulo: 45, cor: "200,0,0" });
    assert.equal(await paginas(m), 3);
    assert.ok(m.length > d.length);
    await assert.rejects(() => N.marcaDagua(L, d, { texto: "  " }), /Digite o texto/);
    await assert.rejects(() => N.marcaDagua(L, d, { texto: "日本語" }), /caracteres/);
  });
  await teste("recortar ajusta a área visível", async () => {
    const d = await pdfDe(2, [600, 800]);
    const r = await L.PDFDocument.load(await N.recortar(L, d, { topo: 10, base: 10, esq: 5, dir: 5 }));
    const c = r.getPage(0).getCropBox();
    assert.ok(Math.abs(c.width - (600 - 10 * 72 / 25.4)) < 0.01);
    assert.ok(Math.abs(c.height - (800 - 20 * 72 / 25.4)) < 0.01);
    await assert.rejects(() => N.recortar(L, d, { topo: 500, base: 500 }), /pequena demais/);
    await assert.rejects(() => N.recortar(L, d, { topo: -1 }), /zero/);
  });
  await teste("imagens para PDF: A4 e tamanho original", async () => {
    const a4 = await L.PDFDocument.load(await N.imagensParaPdf(L, [{ dados: PNG, tipo: "png" }, { dados: PNG, tipo: "png" }], { tamanho: "a4", margem: 10 }));
    assert.equal(a4.getPageCount(), 2);
    assert.ok(Math.abs(a4.getPage(0).getWidth() - 595.28) < 0.01);
    const o = await L.PDFDocument.load(await N.imagensParaPdf(L, [{ dados: PNG, tipo: "png" }], { tamanho: "original", margem: 0 }));
    assert.equal(o.getPage(0).getWidth(), 0.75);
    await assert.rejects(() => N.imagensParaPdf(L, [], {}), /ao menos uma/);
  });
  await teste("arquivo inválido ou protegido gera mensagem amigável", async () => {
    await assert.rejects(() => N.paginasDe(L, new Uint8Array([1, 2, 3])), /Não foi possível ler/);
  });
  await teste("CRC32 e ZIP com a estrutura esperada", () => {
    assert.equal(N.crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
    const z = N.criarZip([{ nome: "a.txt", dados: new TextEncoder().encode("olá") }, { nome: "b.txt", dados: new Uint8Array([1, 2, 3]) }]);
    const v = new DataView(z.buffer);
    assert.equal(v.getUint32(0, true), 0x04034b50);
    assert.equal(v.getUint32(z.length - 22, true), 0x06054b50);
    assert.equal(v.getUint16(z.length - 22 + 10, true), 2);
  });
  await teste("nomes e tamanhos", () => {
    assert.equal(N.nomeBase("Relatório Final (v2).pdf"), "Relatorio-Final-v2");
    assert.equal(N.nomeBase(""), "arquivo");
    assert.equal(N.formatarTamanho(512), "512 B");
    assert.equal(N.formatarTamanho(2048), "2 KB");
    assert.equal(N.formatarTamanho(5 * 1048576), "5,0 MB");
  });
  await teste("busca por significado: trechos com sobreposição, sem atravessar páginas e sem hifenização", () => {
    const palavras = (n, pre) => Array.from({ length: n }, (_, i) => pre + i).join(" ");
    const tr = N.dividirEmTrechos([{ p: 1, texto: palavras(300, "a") }, { p: 2, texto: palavras(40, "b") }, { p: 3, texto: "curto demais" }], { palavras: 100, sobre: 20 });
    assert.deepEqual(tr.map((x) => x.p), [1, 1, 1, 1, 2]);
    const a = tr[0].t.split(" "), b = tr[1].t.split(" ");
    assert.equal(a.length, 100);
    assert.deepEqual(a.slice(-20), b.slice(0, 20)); // sobreposição de 20 palavras
    assert.ok(tr[3].t.split(" ").length >= 8 && tr[3].t.endsWith("a299"));
    assert.ok(!tr.some((x) => x.p === 3)); // página quase vazia é ignorada
    const h = N.dividirEmTrechos([{ p: 5, texto: "A divini-\nzação do rei acadiano foi um processo político longo e complexo de legitimação" }]);
    assert.ok(h[0].t.includes("divinização") && h.length === 1);
  });

  await teste("busca por significado: classificar devolve os vetores mais próximos", () => {
    const n = (v) => { const m = Math.hypot(...v); return v.map((x) => x / m); };
    const vet = [n([1, 0, 0]), n([0.9, 0.1, 0]), n([0, 1, 0]), null, n([0, 0, 1])];
    const r = N.classificar(n([1, 0.05, 0]), vet, 3);
    assert.deepEqual(r.map((x) => x.i), [0, 1, 2]);
    assert.ok(r[0].s > r[1].s && r[1].s > r[2].s);
    assert.equal(N.classificar(n([0, 0, 1]), vet, 1)[0].i, 4);
  });

  console.log(`\n${ok} testes de PDF passaram.`);
})().catch((e) => { console.error(e); process.exit(1); });
