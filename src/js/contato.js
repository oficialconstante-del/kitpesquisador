/* Formulário de contato.
   A validação (validar) é separada da interface para poder ser testada em Node.
   O envio vai por fetch para um Google Apps Script publicado como aplicativo da web, que grava a mensagem
   numa planilha e avisa o responsável por e-mail. O endereço do responsável nunca aparece no site. */

const LIMITE_MENSAGEM = 500;
const TIPOS = ["Dúvida", "Sugestão", "Crítica", "Elogio"];
const ESPERA_MINIMA_MS = 3000; // formulários preenchidos mais rápido que isso são tratados como robô

const tamanho = (s) => Array.from(String(s || "")).length; // conta caracteres, não unidades UTF-16

// Valida e normaliza os campos. Devolve { erros: {campo: texto}, dados }.
function validar(entrada) {
  const e = entrada || {};
  const limpa = (v, max) => String(v == null ? "" : v).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "").trim().slice(0, max);
  const dados = {
    nome: limpa(e.nome, 100),
    email: limpa(e.email, 254),
    whatsapp: limpa(e.whatsapp, 30),
    tipo: limpa(e.tipo, 20),
    assunto: limpa(e.assunto, 120),
    mensagem: String(e.mensagem == null ? "" : e.mensagem).replace(/\r\n?/g, "\n").trim(),
  };
  const erros = {};
  if (!dados.nome) erros.nome = "Informe o seu nome.";
  if (!dados.email) erros.email = "Informe o seu e-mail.";
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(dados.email)) erros.email = "Esse e-mail não parece válido.";
  if (dados.whatsapp) {
    const digitos = dados.whatsapp.replace(/\D/g, "");
    if (!/^[\d\s()+\-.]+$/.test(dados.whatsapp) || digitos.length < 10 || digitos.length > 13) {
      erros.whatsapp = "Use o DDD e o número, por exemplo (47) 99999-9999, ou deixe em branco.";
    }
  }
  if (!TIPOS.includes(dados.tipo)) erros.tipo = "Escolha o tipo da mensagem.";
  if (!dados.assunto) erros.assunto = "Informe o assunto.";
  if (!dados.mensagem) erros.mensagem = "Escreva a sua mensagem.";
  else if (tamanho(dados.mensagem) > LIMITE_MENSAGEM) erros.mensagem = `A mensagem passa de ${LIMITE_MENSAGEM} caracteres.`;
  return { erros, dados };
}

function iniciarContato() {
  const form = document.getElementById("contato-form");
  if (!form) return;
  const endpoint = form.dataset.endpoint;
  const status = document.getElementById("contato-status");
  const botao = document.getElementById("contato-enviar");
  const contador = document.getElementById("contato-contador");
  const msg = form.elements.mensagem;
  const abertura = performance.now();
  let enviando = false;

  const mostrar = (texto, tipo) => { status.textContent = texto; status.className = "contato-status " + (tipo || ""); };
  const atualizarContador = () => {
    const n = tamanho(msg.value);
    contador.textContent = `${n} de ${LIMITE_MENSAGEM} caracteres`;
    contador.classList.toggle("contato-excedeu", n > LIMITE_MENSAGEM);
  };
  msg.addEventListener("input", atualizarContador);
  atualizarContador();

  const limparErros = () => {
    form.querySelectorAll(".contato-erro").forEach((n) => { n.textContent = ""; });
    form.querySelectorAll("[aria-invalid]").forEach((n) => n.removeAttribute("aria-invalid"));
  };

  async function enviar(corpo) {
    const opcoes = { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: corpo, redirect: "follow" };
    try {
      const r = await fetch(endpoint, opcoes);
      const j = await r.json();
      return { ok: !!j.ok, erro: j.erro, confirmado: true };
    } catch (_) {
      // Falha de leitura da resposta (rede, CORS). Reenvia sem ler a resposta; o mesmo "id" evita mensagem duplicada.
      try {
        await fetch(endpoint, { ...opcoes, mode: "no-cors" });
        return { ok: true, confirmado: false };
      } catch (__) {
        return { ok: false, erro: "Não foi possível enviar agora. Verifique a conexão e tente de novo." };
      }
    }
  }

  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if (enviando) return;
    limparErros();
    const campos = Object.fromEntries(new FormData(form).entries());
    const { erros, dados } = validar(campos);
    const nomes = Object.keys(erros);
    if (nomes.length) {
      nomes.forEach((c) => {
        const caixa = document.getElementById("erro-" + c), campo = form.elements[c];
        if (caixa) caixa.textContent = erros[c];
        if (campo) campo.setAttribute("aria-invalid", "true");
      });
      mostrar("Corrija os campos indicados e envie de novo.", "erro");
      form.elements[nomes[0]].focus();
      return;
    }
    // Armadilha para robôs: o campo "site" fica escondido; se vier preenchido, finge sucesso sem enviar.
    if (campos.site) { form.reset(); atualizarContador(); mostrar("Mensagem enviada. Obrigado!", "ok"); return; }

    enviando = true; botao.disabled = true; mostrar("Enviando…", "");
    const id = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
    const r = await enviar(JSON.stringify({ ...dados, id, t: Math.round(performance.now() - abertura), site: "" }));
    if (r.ok) {
      form.reset(); atualizarContador();
      mostrar(r.confirmado
        ? "Mensagem enviada. Obrigado! Responderemos para o e-mail informado."
        : "Mensagem enviada, mas o navegador não confirmou o recebimento. Se não houver resposta em alguns dias, envie de novo.", "ok");
      setTimeout(() => { botao.disabled = false; enviando = false; }, 30000); // evita envios em sequência
    } else {
      mostrar(r.erro || "Não foi possível enviar. Tente de novo.", "erro");
      botao.disabled = false; enviando = false;
    }
  });
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciarContato);
  else iniciarContato();
}
if (typeof module !== "undefined" && module.exports) module.exports = { validar, tamanho, LIMITE_MENSAGEM, TIPOS };
