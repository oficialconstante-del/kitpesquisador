/* Worker da "IA local" do Kit Pesquisador: calcula vetores de significado (embeddings) de textos com o modelo multilíngue
   Xenova/multilingual-e5-small, direto no navegador. Usado pelo Mapa de referências e pelo Studio PDF.
   Nada do que é vetorizado sai do computador do visitante; só o modelo é baixado (uma vez, e fica no cache do navegador).

   Protocolo. Entrada: { id, textos: [...] }; os textos já devem trazer o prefixo do E5 ("passage: " ou "query: ").
   Saídas (sempre com o mesmo id):
     { tipo: "download", p }                    progresso do download do modelo (p.file, p.loaded, p.total)
     { tipo: "pronto", dispositivo, dtype }     modelo carregado; dispositivo = "webgpu" ou "wasm"
     { tipo: "progresso", feito, total }        textos vetorizados até agora
     { tipo: "fim", vetores: [Float32Array] }   um vetor normalizado por texto, na mesma ordem
     { tipo: "erro", msg }

   Desempenho medido (trechos de ~190 palavras): WebGPU em meia precisão ≈ 100 ms por trecho; WebAssembly quantizado ≈ 600 ms.
   Por isso a placa de vídeo é tentada primeiro; sem WebGPU, ou se ela falhar, o worker cai para o processador. */

const BIBLIOTECA = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.1";
const MODELO = "Xenova/multilingual-e5-small";

let extrator = null, dispositivo = "", tipoDado = "";
let fila = Promise.resolve();

function enviar(id, msg) { self.postMessage(Object.assign({ id }, msg)); }

async function carregar(id) {
  if (extrator) return;
  // import() dinâmico, não "import ... from": com a política de segurança de conteúdo do site, o import estático de um
  // módulo externo dentro de um worker é bloqueado, e o dinâmico funciona.
  const T = await import(BIBLIOTECA);
  T.env.allowLocalModels = false;
  const tentativas = [];
  try {
    const adaptador = self.navigator && navigator.gpu ? await navigator.gpu.requestAdapter() : null;
    if (adaptador) tentativas.push(["webgpu", adaptador.features.has("shader-f16") ? "fp16" : "fp32"]);
  } catch (e) { /* sem WebGPU: segue para o processador */ }
  tentativas.push(["wasm", "q8"]);
  let ultimo = null;
  for (const [dev, dtype] of tentativas) {
    try {
      const ex = await T.pipeline("feature-extraction", MODELO, { device: dev, dtype, progress_callback: (p) => enviar(id, { tipo: "download", p }) });
      await ex(["query: teste"], { pooling: "mean", normalize: true }); // confere que o dispositivo realmente executa o modelo
      extrator = ex; dispositivo = dev; tipoDado = dtype;
      return;
    } catch (e) { ultimo = e; }
  }
  throw ultimo || new Error("Não foi possível carregar o modelo.");
}

async function processar(id, textos) {
  await carregar(id);
  enviar(id, { tipo: "pronto", dispositivo, dtype: tipoDado });
  // Textos de tamanho parecido no mesmo lote desperdiçam menos cálculo com preenchimento.
  const ordem = textos.map((t, i) => i).sort((a, b) => textos[a].length - textos[b].length);
  const saida = new Array(textos.length);
  const LOTE = 8;
  for (let i = 0; i < ordem.length; i += LOTE) {
    const indices = ordem.slice(i, i + LOTE);
    const t = await extrator(indices.map((k) => textos[k]), { pooling: "mean", normalize: true });
    const linhas = t.tolist(); // tolist() devolve números comuns, também quando o modelo roda em meia precisão
    indices.forEach((k, j) => { saida[k] = Float32Array.from(linhas[j]); });
    enviar(id, { tipo: "progresso", feito: Math.min(i + LOTE, ordem.length), total: ordem.length });
  }
  enviar(id, { tipo: "fim", vetores: saida });
}

self.onmessage = (ev) => {
  const { id, textos } = ev.data || {};
  if (!Array.isArray(textos)) return;
  // Um pedido por vez: dois em paralelo disputariam a mesma memória da placa de vídeo.
  fila = fila.then(() => processar(id, textos)).catch((e) => enviar(id, { tipo: "erro", msg: String((e && e.message) || e) }));
};
