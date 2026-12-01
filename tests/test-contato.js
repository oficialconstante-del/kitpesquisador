// Testes da validação do formulário de contato (contato.js).
const assert = require("assert");
const C = require("../src/js/contato.js");

let ok = 0;
function teste(nome, fn) {
  try { fn(); ok++; console.log("ok - " + nome); }
  catch (e) { console.error("FALHOU - " + nome + "\n" + (e.stack || e)); process.exit(1); }
}
const base = { nome: "Ana Souza", email: "ana@exemplo.com.br", whatsapp: "", tipo: "Dúvida", assunto: "Sobre o mapa", mensagem: "Olá!" };

teste("formulário válido não tem erros e o WhatsApp é opcional", () => {
  assert.deepEqual(C.validar(base).erros, {});
  assert.deepEqual(C.validar({ ...base, whatsapp: "(47) 99999-9999" }).erros, {});
});
teste("campos obrigatórios vazios geram erro", () => {
  const e = C.validar({}).erros;
  assert.deepEqual(Object.keys(e).sort(), ["assunto", "email", "mensagem", "nome", "tipo"]);
});
teste("e-mail inválido é recusado", () => {
  for (const m of ["ana", "ana@", "ana@x", "a na@x.com", "ana@@x.com"]) assert.ok(C.validar({ ...base, email: m }).erros.email, m);
});
teste("WhatsApp precisa ter de 10 a 13 dígitos e só caracteres de telefone", () => {
  assert.ok(C.validar({ ...base, whatsapp: "12345" }).erros.whatsapp);
  assert.ok(C.validar({ ...base, whatsapp: "abc 47 99999-9999" }).erros.whatsapp);
  assert.deepEqual(C.validar({ ...base, whatsapp: "+55 47 99999-9999" }).erros, {});
});
teste("tipo só aceita as quatro opções", () => {
  for (const t of C.TIPOS) assert.deepEqual(C.validar({ ...base, tipo: t }).erros, {});
  assert.ok(C.validar({ ...base, tipo: "Outro" }).erros.tipo);
});
teste("mensagem: limite de 500 caracteres (emoji conta como um)", () => {
  assert.deepEqual(C.validar({ ...base, mensagem: "a".repeat(500) }).erros, {});
  assert.ok(C.validar({ ...base, mensagem: "a".repeat(501) }).erros.mensagem);
  assert.deepEqual(C.validar({ ...base, mensagem: "😀".repeat(500) }).erros, {});
  assert.ok(C.validar({ ...base, mensagem: "   " }).erros.mensagem);
});
teste("campos são aparados e limitados", () => {
  const d = C.validar({ ...base, nome: "  Ana  ", assunto: "x".repeat(300) }).dados;
  assert.equal(d.nome, "Ana");
  assert.equal(d.assunto.length, 120);
});
console.log(`\n${ok} testes passaram.`);
