/*
 * IFL Jovem BH · Processo Seletivo
 * De onde vem cada inscrição: guarda os parâmetros UTM do link que a pessoa abriu.
 *
 * Exemplo de link de divulgação:
 *   .../inscricao.html?utm_source=whatsapp&utm_medium=disparo&utm_campaign=processo_seletivo_2027
 *
 * - Todas as páginas carregam este arquivo. Assim a origem não se perde se a pessoa abrir o link
 *   em outra página, passear pelo site ou recarregar antes de enviar.
 * - Os valores ficam só na aba do navegador (sessionStorage) e não aparecem na página.
 * - Um link com UTM substitui a origem guardada inteira, para não misturar duas divulgações. O
 *   parâmetro que o link não trouxer fica vazio.
 * - Sem UTM no endereço, vale a origem guardada. Sem nada guardado, a origem é "direto".
 *
 * formulario.js manda a origem junto com a inscrição, e a planilha grava cada parâmetro na coluna
 * de mesmo nome (veja CAMPOS_UTM em apps-script/Config.js).
 */
(function () {
  'use strict';

  var CAMPOS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
  var CHAVE_SESSAO = 'ifl-ps-origem';
  var SEM_ORIGEM = 'direto';
  var TAMANHO_MAXIMO = 150;

  /* Monta a origem com os cinco campos, a partir de uma função que devolve o valor de cada um. */
  function montar(obterValor) {
    var origem = {};
    CAMPOS.forEach(function (campo) {
      var valor = obterValor(campo);
      origem[campo] = typeof valor === 'string' ? valor.replace(/\s+/g, ' ').trim().slice(0, TAMANHO_MAXIMO) : '';
    });
    return origem;
  }

  function temValor(origem) {
    return CAMPOS.some(function (campo) { return origem[campo] !== ''; });
  }

  function doEndereco() {
    try {
      var parametros = new URLSearchParams(window.location.search);
      return montar(function (campo) { return parametros.get(campo); });
    } catch (erro) {
      return montar(function () { return ''; });
    }
  }

  function daSessao() {
    try {
      var guardada = JSON.parse(window.sessionStorage.getItem(CHAVE_SESSAO)) || {};
      return montar(function (campo) { return guardada[campo]; });
    } catch (erro) {
      return montar(function () { return ''; });
    }
  }

  function guardar(origem) {
    try {
      window.sessionStorage.setItem(CHAVE_SESSAO, JSON.stringify(origem));
    } catch (erro) {
      /* Navegador sem sessionStorage: a origem vale enquanto esta página estiver aberta. */
    }
  }

  var atual = doEndereco();
  if (temValor(atual)) guardar(atual);
  else atual = daSessao();
  if (!temValor(atual)) atual = montar(function () { return SEM_ORIGEM; });

  window.IFLOrigem = {
    /* Os cinco parâmetros, prontos para ir com a inscrição. */
    ler: function () { return montar(function (campo) { return atual[campo]; }); }
  };
})();
